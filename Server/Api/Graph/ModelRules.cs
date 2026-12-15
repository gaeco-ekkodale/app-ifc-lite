// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.Text.Json;
using Gaeco.IfcLite.Api.FileReferences;

namespace Gaeco.IfcLite.Api.Graph;

/// <summary>What a selected node is for the viewer.</summary>
public enum NodeKind
{
    /// <summary>An IFC element: selected and framed in its storey.</summary>
    Element,
    /// <summary>An IfcBuildingStorey: only the storey.</summary>
    Storey,
    /// <summary>An IfcProject or IfcBuilding: the whole model.</summary>
    Project,
    /// <summary>A platform building: every model of the IfcProjects above its IfcBuildings.</summary>
    Building,
    /// <summary>A file reference: its model.</summary>
    File,
}

/// <summary>Where a node sits in the spatial structure of its IFC models.</summary>
/// <param name="Projects">The IfcProjects above the node (the node itself if it is one).</param>
/// <param name="StoreyId">The node itself if it is an IfcBuildingStorey, else the nearest one above it, if any.</param>
/// <param name="Path">The nodes passed on the way up, the node itself and the IfcProjects included.</param>
public sealed record Ancestry(IReadOnlyList<string> Projects, string? StoreyId, IReadOnlyList<string> Path);

/// <summary>
/// The rules from a selected node to the IFC models that show it, free of I/O (UC-11 2.5):
/// element → up the spatial structure (parent → child edges of the IFC importer) to the IfcProject;
/// platform building → BuildingHasIfcBuilding → IfcBuilding → up to the IfcProject; IfcProject ← mont:isAbout ← mont:IfcFileResource.
/// IFClite resolves the GlobalId in the loaded models itself (SELECT_BY_GUID); gaeco stores no mapping.
/// </summary>
public static class ModelRules
{
    public const string PlatformBuilding = "https://ibpdi.org/ontology/2.0/Building";

    /// <summary>The edge from the platform building to each IfcBuilding of an upload (gaeco links ontology, matched by local name).</summary>
    public const string BuildingHasIfcBuilding = "BuildingHasIfcBuilding";

    /// <summary>The way up stops after this many steps, whatever the graph holds.</summary>
    public const int MaxDepth = 32;

    /// <summary>The storey views get at most this many elements of the storey.</summary>
    public const int StoreyLimit = 3000;

    /// <summary>The property the IFC importer stores an element's GlobalId under (IFC 4.3 guideline).</summary>
    public const string GlobalIdProperty = "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/prop/GlobalId";

    private static readonly string[] GlobalIdNames = ["GlobalId", "global_id", "globalId"];

    public static bool IsProject(string? classification) => GraphValues.LocalName(classification) == "IfcProject";

    public static bool IsStorey(string? classification) => GraphValues.LocalName(classification) == "IfcBuildingStorey";

    public static bool IsFileReference(string? classification) => classification == FileReferenceVocabulary.IfcFileResource;

    public static bool IsPlatformBuilding(string? classification) => classification == PlatformBuilding;

    public static bool IsBuildingHasIfcBuilding(string predicate) => GraphValues.LocalName(predicate) == BuildingHasIfcBuilding;

    /// <summary>Edges of the spatial structure: every edge but mont:isAbout and BuildingHasIfcBuilding, parent as subject.</summary>
    public static bool IsStructure(string predicate) =>
        predicate != FileReferenceVocabulary.IsAbout && !IsBuildingHasIfcBuilding(predicate);

    public static NodeKind KindOf(string classification) =>
        IsFileReference(classification) ? NodeKind.File
        : IsPlatformBuilding(classification) ? NodeKind.Building
        : IsStorey(classification) ? NodeKind.Storey
        : IsProject(classification) || GraphValues.LocalName(classification) == "IfcBuilding" ? NodeKind.Project
        : NodeKind.Element;

    /// <summary>The IFC GlobalId of a node: a value whose property's local name is GlobalId (or a variant), if the user may read it.</summary>
    public static string? GlobalIdOf(IReadOnlyDictionary<string, string?> values, Func<string, bool> mayRead) =>
        GraphValues.ByLocalName(values, mayRead, GlobalIdNames);

    /// <summary>The <c>jsonb</c> containment filter (<c>@&gt;</c>) for the nodes whose GlobalId value is <paramref name="globalId"/>.</summary>
    public static string GlobalIdFilter(string globalId) =>
        JsonSerializer.Serialize(new Dictionary<string, string> { [GlobalIdProperty] = globalId });

    /// <summary>
    /// Walks up the spatial structure, level by level, and stops at each IfcProject.
    /// <paramref name="parentsOf"/> answers the structure edges whose child is one of the given nodes,
    /// with the classification of the parent.
    /// </summary>
    public static async Task<Ancestry> WalkUpAsync(
        string nodeId,
        string classification,
        Func<IReadOnlyCollection<string>, Task<IReadOnlyList<(string Parent, string Classification)>>> parentsOf)
    {
        if (IsProject(classification))
            return new Ancestry([nodeId], null, [nodeId]);
        return await WalkUpAsync([nodeId], IsStorey(classification) ? nodeId : null, parentsOf);
    }

    /// <summary>The IfcProjects above the IfcBuildings of a platform building (the targets of its BuildingHasIfcBuilding edges).</summary>
    public static async Task<IReadOnlyList<string>> ProjectsOfBuildingAsync(
        IEnumerable<string> ifcBuildings,
        Func<IReadOnlyCollection<string>, Task<IReadOnlyList<(string Parent, string Classification)>>> parentsOf) =>
        (await WalkUpAsync([.. ifcBuildings.Distinct(StringComparer.Ordinal)], null, parentsOf)).Projects;

    private static async Task<Ancestry> WalkUpAsync(
        IReadOnlyCollection<string> nodes,
        string? storey,
        Func<IReadOnlyCollection<string>, Task<IReadOnlyList<(string Parent, string Classification)>>> parentsOf)
    {
        var projects = new List<string>();
        var path = new List<string>(nodes);
        var seen = new HashSet<string>(nodes, StringComparer.Ordinal);
        IReadOnlyCollection<string> level = nodes;
        for (var depth = 0; depth < MaxDepth && level.Count > 0; depth++)
        {
            var next = new List<string>();
            foreach (var (parent, parentClassification) in await parentsOf(level))
            {
                if (!seen.Add(parent))
                    continue;
                path.Add(parent);
                if (IsProject(parentClassification))
                {
                    projects.Add(parent);
                    continue;
                }
                if (storey is null && IsStorey(parentClassification))
                    storey = parent;
                next.Add(parent);
            }
            level = next;
        }
        return new Ancestry(projects, storey, path);
    }

    /// <summary>
    /// Everything below a node in the spatial structure, level by level, up to <paramref name="limit"/>
    /// nodes. <paramref name="childrenOf"/> answers the children of the given nodes.
    /// </summary>
    public static async Task<IReadOnlyList<string>> WalkDownAsync(
        string nodeId,
        Func<IReadOnlyCollection<string>, Task<IReadOnlyList<string>>> childrenOf,
        int limit = StoreyLimit)
    {
        var below = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal) { nodeId };
        IReadOnlyCollection<string> level = [nodeId];
        while (level.Count > 0 && below.Count < limit)
        {
            var next = new List<string>();
            foreach (var child in await childrenOf(level))
            {
                if (below.Count >= limit)
                    break;
                if (!seen.Add(child))
                    continue;
                below.Add(child);
                next.Add(child);
            }
            level = next;
        }
        return below;
    }

    /// <summary>
    /// The building a view belongs to, for keeping models while the user stays in it: the platform
    /// building itself, else the platform buildings of the IfcBuildings on the way up, else the projects, else the files.
    /// </summary>
    public static string BuildingKey(string nodeId, NodeKind kind, IEnumerable<string> buildingsOnPath, IReadOnlyCollection<string> projects, IEnumerable<string> files)
    {
        if (kind == NodeKind.Building)
            return nodeId;
        var buildings = buildingsOnPath.Distinct().Order(StringComparer.Ordinal).ToList();
        IEnumerable<string> parts = buildings.Count > 0 ? buildings : projects.Distinct().Order(StringComparer.Ordinal);
        var key = string.Join(',', parts);
        return key.Length > 0 ? key : string.Join(',', files.Order(StringComparer.Ordinal));
    }
}
