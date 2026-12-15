// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using FastEndpoints;
using Gaeco.IfcLite.Api.Graph;

namespace Gaeco.IfcLite.Api.Endpoints;

/// <summary><c>GET /api/models</c>: the use cases assigned to the app with their IFC models (file references), as far as the user may see them.</summary>
public sealed class GetModelsEndpoint(ModelGraph graph) : EndpointWithoutRequest<ModelOverview>
{
    public override void Configure()
    {
        Get("models");
        Summary(s =>
        {
            s.Summary = "The use cases assigned to the app in which the user may read IFC models, each with its models";
            s.Description = "listed is false while the assigned use cases are not all known yet.";
        });
    }

    public override async Task HandleAsync(CancellationToken ct) => await Send.OkAsync(await graph.ModelsAsync(ct), ct);
}

public sealed class NodeViewRequest
{
    public string NodeId { get; set; } = string.Empty;

    /// <summary>The use case to look in first, e.g. the one the host selected the node in.</summary>
    [QueryParam]
    public Guid? UseCaseId { get; set; }
}

/// <summary><c>GET /api/nodes/{nodeId}/view</c>: a selected node in its IFC models.</summary>
public sealed class GetNodeViewEndpoint(ModelGraph graph) : Endpoint<NodeViewRequest, NodeView>
{
    public override void Configure()
    {
        Get("nodes/{nodeId}/view");
        Summary(s =>
        {
            s.Summary = "The IFC models that show a node, its GlobalId and its storey";
            s.Description = "Only use cases assigned to the app and what the user's groups may read there. 404 when none of them holds the node for the user.";
        });
    }

    public override async Task HandleAsync(NodeViewRequest req, CancellationToken ct)
    {
        if (await graph.ViewAsync(req.NodeId, req.UseCaseId, ct) is { } view)
            await Send.OkAsync(view, ct);
        else
            await Send.NotFoundAsync(ct);
    }
}

public sealed class StoreyRequest
{
    public Guid UseCaseId { get; set; }

    public string StoreyId { get; set; } = string.Empty;
}

/// <summary><c>GET /api/use-cases/{useCaseId}/storeys/{storeyId}/global-ids</c>: the GlobalIds of a storey for the storey views.</summary>
public sealed class GetStoreyGlobalIdsEndpoint(ModelGraph graph) : Endpoint<StoreyRequest, IReadOnlyList<string>>
{
    public override void Configure()
    {
        Get("use-cases/{useCaseId}/storeys/{storeyId}/global-ids");
        Summary(s => s.Summary = "The GlobalIds of the elements below an IfcBuildingStorey that the user may read (at most 3000)");
    }

    public override async Task HandleAsync(StoreyRequest req, CancellationToken ct) =>
        await Send.OkAsync(await graph.StoreyGlobalIdsAsync(req.UseCaseId, req.StoreyId, ct), ct);
}

public sealed class ElementRequest
{
    public Guid UseCaseId { get; set; }

    public string GlobalId { get; set; } = string.Empty;

    /// <summary>The file reference of the model the element was picked in; decides when the use case holds the model twice.</summary>
    [QueryParam]
    public string? FileNodeId { get; set; }
}

/// <summary><c>GET /api/use-cases/{useCaseId}/elements/{globalId}</c>: the node of an element picked in the viewer.</summary>
public sealed class GetElementEndpoint(ModelGraph graph) : Endpoint<ElementRequest, ElementNode>
{
    public override void Configure()
    {
        Get("use-cases/{useCaseId}/elements/{globalId}");
        Summary(s => s.Summary = "The graph node of an IFC GlobalId in the use case; 404 when there is none the user may read");
    }

    public override async Task HandleAsync(ElementRequest req, CancellationToken ct)
    {
        if (await graph.ElementAsync(req.UseCaseId, req.GlobalId, req.FileNodeId, ct) is { } node)
            await Send.OkAsync(node, ct);
        else
            await Send.NotFoundAsync(ct);
    }
}
