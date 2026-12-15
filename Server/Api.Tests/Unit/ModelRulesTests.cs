// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using Gaeco.IfcLite.Api.FileReferences;
using Gaeco.IfcLite.Api.Graph;

namespace Gaeco.IfcLite.Api.Tests.Unit;

public class ModelRulesTests
{
    private const string Ifc = "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/";
    private const string Contains = "https://example.org/ifc#containsElement";
    private const string BuildingHasIfcBuilding = "http://gaeco.example.org/links#BuildingHasIfcBuilding";

    /// <summary>project → site → building → storey → wall, plus a second project above the building, an isAbout edge and the platform building's edge to the building.</summary>
    private static readonly (string Parent, string Predicate, string Child)[] Edges =
    [
        ("project", Contains, "site"),
        ("other-project", Contains, "building"),
        ("site", Contains, "building"),
        ("building", Contains, "storey"),
        ("storey", Contains, "wall"),
        ("storey", Contains, "slab"),
        ("wall", Contains, "opening"),
        ("file", FileReferenceVocabulary.IsAbout, "wall"),
        ("platform", BuildingHasIfcBuilding, "building"),
    ];

    private static readonly Dictionary<string, string> Classes = new()
    {
        ["project"] = Ifc + "IfcProject",
        ["other-project"] = Ifc + "IfcProject",
        ["site"] = Ifc + "IfcSite",
        ["building"] = Ifc + "IfcBuilding",
        ["storey"] = Ifc + "IfcBuildingStorey",
        ["wall"] = Ifc + "IfcWall",
        ["slab"] = Ifc + "IfcSlab",
        ["opening"] = Ifc + "IfcOpeningElement",
        ["file"] = FileReferenceVocabulary.IfcFileResource,
        ["platform"] = ModelRules.PlatformBuilding,
    };

    private static Task<IReadOnlyList<(string Parent, string Classification)>> Parents(IReadOnlyCollection<string> children) =>
        Task.FromResult<IReadOnlyList<(string, string)>>(
            [.. Edges.Where(e => children.Contains(e.Child) && ModelRules.IsStructure(e.Predicate)).Select(e => (e.Parent, Classes[e.Parent]))]);

    private static Task<IReadOnlyList<string>> Children(IReadOnlyCollection<string> parents) =>
        Task.FromResult<IReadOnlyList<string>>(
            [.. Edges.Where(e => parents.Contains(e.Parent) && ModelRules.IsStructure(e.Predicate)).Select(e => e.Child)]);

    [Fact]
    public async Task An_element_finds_every_project_above_it_and_its_nearest_storey()
    {
        var ancestry = await ModelRules.WalkUpAsync("opening", Classes["opening"], Parents);

        ancestry.Projects.ShouldBe(["other-project", "project"], ignoreOrder: true);
        ancestry.StoreyId.ShouldBe("storey");
        ancestry.Path.ShouldBe(["opening", "wall", "storey", "building", "other-project", "site", "project"], ignoreOrder: true);
    }

    [Fact]
    public async Task A_platform_building_finds_the_projects_above_its_IfcBuildings()
    {
        var ifcBuildings = Edges.Where(e => e.Parent == "platform" && ModelRules.IsBuildingHasIfcBuilding(e.Predicate)).Select(e => e.Child);

        (await ModelRules.ProjectsOfBuildingAsync(ifcBuildings, Parents)).ShouldBe(["other-project", "project"], ignoreOrder: true);
        (await ModelRules.ProjectsOfBuildingAsync([], Parents)).ShouldBeEmpty();
    }

    [Fact]
    public async Task A_storey_is_its_own_storey()
    {
        var ancestry = await ModelRules.WalkUpAsync("storey", Classes["storey"], Parents);

        ancestry.Projects.ShouldBe(["other-project", "project"], ignoreOrder: true);
        ancestry.StoreyId.ShouldBe("storey");
    }

    [Fact]
    public async Task A_project_is_its_own_project_and_isAbout_or_BuildingHasIfcBuilding_are_no_structure()
    {
        var ancestry = await ModelRules.WalkUpAsync("project", Classes["project"], Parents);
        ancestry.Projects.ShouldBe(["project"]);
        ancestry.StoreyId.ShouldBeNull();
        ancestry.Path.ShouldBe(["project"]);

        ModelRules.IsStructure(FileReferenceVocabulary.IsAbout).ShouldBeFalse();
        ModelRules.IsStructure(BuildingHasIfcBuilding).ShouldBeFalse();
        ModelRules.IsStructure(Contains).ShouldBeTrue();
    }

    [Fact]
    public async Task The_storey_context_is_everything_below_it_up_to_the_limit()
    {
        (await ModelRules.WalkDownAsync("storey", Children)).ShouldBe(["wall", "slab", "opening"]);
        (await ModelRules.WalkDownAsync("storey", Children, limit: 2)).ShouldBe(["wall", "slab"]);
    }

    [Theory]
    [InlineData("wall", NodeKind.Element)]
    [InlineData("storey", NodeKind.Storey)]
    [InlineData("building", NodeKind.Project)]
    [InlineData("project", NodeKind.Project)]
    [InlineData("file", NodeKind.File)]
    [InlineData("platform", NodeKind.Building)]
    public void Kind_follows_the_classification(string node, NodeKind kind) => ModelRules.KindOf(Classes[node]).ShouldBe(kind);

    [Fact]
    public void Building_key_prefers_the_platform_building_then_the_projects_then_the_files()
    {
        ModelRules.BuildingKey("platform", NodeKind.Building, ["x"], ["p"], ["f"]).ShouldBe("platform");
        ModelRules.BuildingKey("wall", NodeKind.Element, ["b2", "b1", "b1"], ["p"], ["f"]).ShouldBe("b1,b2");
        ModelRules.BuildingKey("wall", NodeKind.Element, [], ["p2", "p1"], ["f"]).ShouldBe("p1,p2");
        ModelRules.BuildingKey("file", NodeKind.File, [], [], ["f"]).ShouldBe("f");
    }

    [Fact]
    public void GlobalId_is_read_by_local_name_only_where_the_user_may_read_it()
    {
        var values = new Dictionary<string, string?> { ["https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/prop/GlobalId"] = "2O2Fr$t4X7Zf8NOew3FLOH" };

        ModelRules.GlobalIdOf(values, _ => true).ShouldBe("2O2Fr$t4X7Zf8NOew3FLOH");
        ModelRules.GlobalIdOf(values, _ => false).ShouldBeNull();
    }

    [Fact]
    public void GlobalId_filter_names_the_value_under_the_IFC_GlobalId_property()
    {
        var filter = System.Text.Json.JsonDocument.Parse(ModelRules.GlobalIdFilter("0x\"$+Ab")).RootElement;

        var property = filter.EnumerateObject().ShouldHaveSingleItem();
        property.Name.ShouldBe(ModelRules.GlobalIdProperty);
        property.Value.GetString().ShouldBe("0x\"$+Ab");
    }
}
