// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using Gaeco.Graph.Contracts;
using Gaeco.Graph.Projection;
using Gaeco.UseCase.Projection;
using Gaeco.IfcLite.Api.FileReferences;
using Microsoft.EntityFrameworkCore;

namespace Gaeco.IfcLite.Api.Graph;

/// <summary>An IFC model: the file reference of one upload.</summary>
public sealed record ModelFile(string FileNodeId, string Name);

/// <summary>The models of one use case.</summary>
public sealed record UseCaseModels(Guid UseCaseId, string Name, IReadOnlyList<ModelFile> Models);

/// <summary>The use cases to choose from, with their models.</summary>
/// <param name="Listed">False while the graph projection does not know all use cases assigned to the service yet.</param>
public sealed record ModelOverview(bool Listed, IReadOnlyList<UseCaseModels> UseCases);

/// <summary>A selected node in its IFC models.</summary>
/// <param name="UseCaseId">The use case the node was found in.</param>
/// <param name="Kind">What the node is for the viewer.</param>
/// <param name="FocusElement">True: select and frame the node's GlobalId; false: show the storey (<see cref="NodeKind.Storey"/>) or the whole models.</param>
/// <param name="GlobalId">The node's IFC GlobalId, if the user may read it.</param>
/// <param name="BuildingKey">Models are kept while the key stays the same.</param>
/// <param name="StoreyId">The storey views' IfcBuildingStorey: the node itself if it is one, else the nearest above it.</param>
/// <param name="Models">The file references to load, ordered by name.</param>
public sealed record NodeView(
    Guid UseCaseId,
    string NodeId,
    string Classification,
    NodeKind Kind,
    bool FocusElement,
    string? GlobalId,
    string BuildingKey,
    string? StoreyId,
    IReadOnlyList<ModelFile> Models);

/// <summary>The graph node of an element picked in the viewer.</summary>
public sealed record ElementNode(Guid UseCaseId, string NodeId, string Classification);

/// <summary>
/// The graph as the calling user may see it: the projection of the state topics of the use cases assigned
/// to the service (<see cref="IGraphProjectionProgress"/>), filtered by the rights of the user's groups.
/// A use case not assigned has nothing. A node is visible when the user has any right on its classification
/// in the use case; of its values only the properties the user may read count. The structure between
/// a node and its IfcProject is walked whatever the user may read; what comes back is filtered.
/// </summary>
public sealed class ModelGraph(IGraphQueries graph, IUseCaseQueries useCases, UserRights rights, IGraphProjectionProgress progress)
    : IFileReferenceLookup
{
    private bool IsAssigned(Guid useCaseId) => progress.Current.UseCases.Contains(useCaseId);

    /// <inheritdoc />
    public async Task<FileReference?> FindAsync(Guid useCaseId, string fileNodeId, CancellationToken cancellationToken)
    {
        if (!IsAssigned(useCaseId))
            return null;
        var node = await graph.Nodes
            .Where(n => n.UseCaseId == useCaseId && n.NodeId == fileNodeId && n.Status == NodeStatus.Active)
            .Select(n => new { n.Classification, n.Values })
            .FirstOrDefaultAsync(cancellationToken);
        if (node is null)
            return null;

        var readable = await ReadableAsync(useCaseId, node.Classification, cancellationToken);
        return readable is null ? null : FileReference.FromValues(fileNodeId, node.Classification, GraphValues.Parse(node.Values), readable.Contains);
    }

    /// <summary>
    /// The use cases assigned to the service in which the user may read file references, ordered by name
    /// (the id while the use case projection does not know it), each with its IFC models.
    /// </summary>
    public async Task<ModelOverview> ModelsAsync(CancellationToken cancellationToken)
    {
        var current = progress.Current;
        var assigned = current.UseCases.ToList();
        var names = await useCases.UseCases
            .Where(u => assigned.Contains(u.UseCaseId))
            .ToDictionaryAsync(u => u.UseCaseId, u => u.Name, cancellationToken);
        var result = new List<UseCaseModels>();
        foreach (var useCaseId in assigned)
        {
            var readable = await ReadableAsync(useCaseId, FileReferenceVocabulary.IfcFileResource, cancellationToken);
            if (readable is null)
                continue;
            var files = await graph.Nodes
                .Where(n => n.UseCaseId == useCaseId && n.Classification == FileReferenceVocabulary.IfcFileResource && n.Status == NodeStatus.Active)
                .Select(n => new { n.NodeId, n.Values })
                .ToListAsync(cancellationToken);
            var name = names.GetValueOrDefault(useCaseId) ?? useCaseId.ToString();
            result.Add(new UseCaseModels(useCaseId, name, Named(files.Select(f => (f.NodeId, f.Values)), readable)));
        }
        return new ModelOverview(current.Listed, [.. result.OrderBy(u => u.Name, StringComparer.CurrentCulture)]);
    }

    /// <summary>
    /// The node in the first assigned use case that holds it and lets the user read it, <paramref name="preferredUseCase"/>
    /// first; null when there is none.
    /// </summary>
    public async Task<NodeView?> ViewAsync(string nodeId, Guid? preferredUseCase, CancellationToken cancellationToken)
    {
        var assigned = progress.Current.UseCases.ToList();
        var candidates = await (
            from node in graph.Nodes
            join useCase in useCases.UseCases on node.UseCaseId equals useCase.UseCaseId into named
            from useCase in named.DefaultIfEmpty()
            where node.NodeId == nodeId && node.Status == NodeStatus.Active && assigned.Contains(node.UseCaseId)
            orderby useCase!.Name
            select new { node.UseCaseId, node.Classification, node.Values }).ToListAsync(cancellationToken);

        foreach (var candidate in candidates.OrderBy(c => c.UseCaseId == preferredUseCase ? 0 : 1))
        {
            var readable = await ReadableAsync(candidate.UseCaseId, candidate.Classification, cancellationToken);
            if (readable is null)
                continue;
            return await ViewAsync(candidate.UseCaseId, nodeId, candidate.Classification, GraphValues.Parse(candidate.Values), readable, cancellationToken);
        }
        return null;
    }

    private async Task<NodeView> ViewAsync(
        Guid useCaseId, string nodeId, string classification, Dictionary<string, string?> values, HashSet<string> readable, CancellationToken cancellationToken)
    {
        var kind = ModelRules.KindOf(classification);
        IReadOnlyList<string> projects = [];
        IReadOnlyList<string> path = [];
        string? storey = null;
        IReadOnlyList<ModelFile> models;

        if (kind == NodeKind.File)
        {
            var name = FileReference.FromValues(nodeId, classification, values, readable.Contains).FileName ?? nodeId;
            models = [new ModelFile(nodeId, name)];
        }
        else
        {
            if (kind == NodeKind.Building)
            {
                var ifcBuildings = (await OutgoingAsync(useCaseId, [nodeId], cancellationToken))
                    .Where(r => ModelRules.IsBuildingHasIfcBuilding(r.Predicate))
                    .Select(r => r.Object);
                projects = await ModelRules.ProjectsOfBuildingAsync(ifcBuildings, level => ParentsAsync(useCaseId, level, cancellationToken));
            }
            else
            {
                var ancestry = await ModelRules.WalkUpAsync(nodeId, classification, level => ParentsAsync(useCaseId, level, cancellationToken));
                projects = ancestry.Projects;
                path = ancestry.Path;
                storey = ancestry.StoreyId;
            }
            models = await FilesAboutAsync(useCaseId, projects, cancellationToken);
        }

        var pathList = path.ToList();
        var buildings = pathList.Count == 0
            ? []
            : await graph.VisibleRelations
                .Where(r => r.UseCaseId == useCaseId && pathList.Contains(r.Object) && r.Predicate != FileReferenceVocabulary.IsAbout)
                .Select(r => new { r.Subject, r.Predicate })
                .ToListAsync(cancellationToken);
        var buildingKey = ModelRules.BuildingKey(nodeId, kind,
            buildings.Where(b => ModelRules.IsBuildingHasIfcBuilding(b.Predicate)).Select(b => b.Subject), projects, models.Select(m => m.FileNodeId));

        return new NodeView(useCaseId, nodeId, classification, kind, kind == NodeKind.Element,
            ModelRules.GlobalIdOf(values, readable.Contains), buildingKey, storey, models);
    }

    /// <summary>
    /// The GlobalIds of the elements below an IfcBuildingStorey (the storey views), of the nodes the
    /// user may read; empty when the user may not read the storey.
    /// </summary>
    public async Task<IReadOnlyList<string>> StoreyGlobalIdsAsync(Guid useCaseId, string storeyId, CancellationToken cancellationToken)
    {
        if (!IsAssigned(useCaseId))
            return [];
        var storey = await graph.Nodes
            .Where(n => n.UseCaseId == useCaseId && n.NodeId == storeyId && n.Status == NodeStatus.Active)
            .Select(n => n.Classification)
            .FirstOrDefaultAsync(cancellationToken);
        if (storey is null || !ModelRules.IsStorey(storey) || await ReadableAsync(useCaseId, storey, cancellationToken) is null)
            return [];

        var below = await ModelRules.WalkDownAsync(storeyId, level => ChildrenAsync(useCaseId, level, cancellationToken));
        var globalIds = new List<string>();
        foreach (var chunk in below.Chunk(500))
        {
            var ids = chunk.ToList();
            var nodes = await graph.Nodes
                .Where(n => n.UseCaseId == useCaseId && ids.Contains(n.NodeId) && n.Status == NodeStatus.Active)
                .Select(n => new { n.Classification, n.Values })
                .ToListAsync(cancellationToken);
            foreach (var node in nodes)
            {
                if (await ReadableAsync(useCaseId, node.Classification, cancellationToken) is { } readable
                    && ModelRules.GlobalIdOf(GraphValues.Parse(node.Values), readable.Contains) is { } globalId)
                    globalIds.Add(globalId);
            }
        }
        return globalIds;
    }

    /// <summary>
    /// The node of a GlobalId picked in the viewer: the node that carries it as its GlobalId value (the
    /// platform gives imported nodes ids of its own), or one named after it. When the same model is in the
    /// use case more than once, the node below the project of <paramref name="fileNodeId"/> (the model the
    /// user picked in) wins. Null when the use case has none the user may read.
    /// </summary>
    public async Task<ElementNode?> ElementAsync(Guid useCaseId, string globalId, string? fileNodeId, CancellationToken cancellationToken)
    {
        if (!IsAssigned(useCaseId))
            return null;
        var byValue = ModelRules.GlobalIdFilter(globalId);
        var candidates = await graph.Nodes
            .Where(n => n.UseCaseId == useCaseId && n.Status == NodeStatus.Active
                        && (n.NodeId == globalId || EF.Functions.JsonContains(n.Values, byValue)))
            .OrderBy(n => n.NodeId)
            .Select(n => new { n.NodeId, n.Classification })
            .ToListAsync(cancellationToken);

        var readable = new List<ElementNode>();
        foreach (var candidate in candidates)
        {
            if (await ReadableAsync(useCaseId, candidate.Classification, cancellationToken) is not null)
                readable.Add(new ElementNode(useCaseId, candidate.NodeId, candidate.Classification));
        }
        if (readable.Count <= 1 || string.IsNullOrEmpty(fileNodeId))
            return readable.FirstOrDefault();

        var projects = (await OutgoingAsync(useCaseId, [fileNodeId], cancellationToken))
            .Where(r => r.Predicate == FileReferenceVocabulary.IsAbout)
            .Select(r => r.Object)
            .ToHashSet(StringComparer.Ordinal);
        foreach (var node in readable)
        {
            var ancestry = await ModelRules.WalkUpAsync(node.NodeId, node.Classification, level => ParentsAsync(useCaseId, level, cancellationToken));
            if (ancestry.Projects.Any(projects.Contains))
                return node;
        }
        return readable[0];
    }

    private async Task<IReadOnlyList<ModelFile>> FilesAboutAsync(Guid useCaseId, IReadOnlyList<string> projects, CancellationToken cancellationToken)
    {
        if (projects.Count == 0)
            return [];
        var readable = await ReadableAsync(useCaseId, FileReferenceVocabulary.IfcFileResource, cancellationToken);
        if (readable is null)
            return [];

        var projectList = projects.ToList();
        var files = await (
            from relation in graph.VisibleRelations
            join node in graph.Nodes on new { relation.UseCaseId, NodeId = relation.Subject } equals new { node.UseCaseId, node.NodeId }
            where relation.UseCaseId == useCaseId && relation.Predicate == FileReferenceVocabulary.IsAbout && projectList.Contains(relation.Object)
                  && node.Classification == FileReferenceVocabulary.IfcFileResource
            select new { node.NodeId, node.Values }).ToListAsync(cancellationToken);
        return Named(files.DistinctBy(f => f.NodeId).Select(f => (f.NodeId, f.Values)), readable);
    }

    private async Task<IReadOnlyList<(string Parent, string Classification)>> ParentsAsync(
        Guid useCaseId, IReadOnlyCollection<string> children, CancellationToken cancellationToken)
    {
        var list = children.ToList();
        var rows = await (
            from relation in graph.VisibleRelations
            join node in graph.Nodes on new { relation.UseCaseId, NodeId = relation.Subject } equals new { node.UseCaseId, node.NodeId }
            where relation.UseCaseId == useCaseId && list.Contains(relation.Object) && relation.Predicate != FileReferenceVocabulary.IsAbout
            select new { relation.Subject, relation.Predicate, node.Classification }).ToListAsync(cancellationToken);
        return [.. rows.Where(r => ModelRules.IsStructure(r.Predicate)).Select(r => (r.Subject, r.Classification))];
    }

    private async Task<IReadOnlyList<string>> ChildrenAsync(Guid useCaseId, IReadOnlyCollection<string> parents, CancellationToken cancellationToken) =>
        [.. (await OutgoingAsync(useCaseId, parents, cancellationToken)).Where(r => ModelRules.IsStructure(r.Predicate)).Select(r => r.Object)];

    private async Task<IReadOnlyList<(string Predicate, string Object)>> OutgoingAsync(
        Guid useCaseId, IReadOnlyCollection<string> subjects, CancellationToken cancellationToken)
    {
        var list = subjects.ToList();
        var rows = await graph.VisibleRelations
            .Where(r => r.UseCaseId == useCaseId && list.Contains(r.Subject))
            .Select(r => new { r.Predicate, r.Object })
            .ToListAsync(cancellationToken);
        return [.. rows.Select(r => (r.Predicate, r.Object))];
    }

    private static List<ModelFile> Named(IEnumerable<(string NodeId, string Values)> files, HashSet<string> readable) =>
        [.. files
            .Select(f => new ModelFile(f.NodeId,
                FileReference.FromValues(f.NodeId, FileReferenceVocabulary.IfcFileResource, GraphValues.Parse(f.Values), readable.Contains).FileName ?? f.NodeId))
            .OrderBy(f => f.Name, StringComparer.CurrentCulture)];

    /// <summary>The properties of the classification the user may read in the use case; null: the user may not see such nodes.</summary>
    private async Task<HashSet<string>?> ReadableAsync(Guid useCaseId, string classification, CancellationToken cancellationToken)
    {
        var properties = await rights.PropertiesAsync(useCaseId, classification, cancellationToken);
        return properties.Count == 0 ? null : properties.Select(p => p.PropertyIdentifier).ToHashSet(StringComparer.Ordinal);
    }
}
