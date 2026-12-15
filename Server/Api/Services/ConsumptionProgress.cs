// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using Gaeco.Access.Projection;
using Gaeco.Graph.Projection;
using Gaeco.UseCase.Projection;

namespace Gaeco.IfcLite.Api.Services;

/// <summary>One stream of the progress hub.</summary>
/// <param name="Source">The stream: <c>useCases</c>, <c>rights</c>, <c>graph</c> or <c>assigned</c> (the use cases assigned to the app).</param>
/// <param name="Pending">What is left; 0 when caught up. For <c>assigned</c>: 1 until they are all known.</param>
/// <param name="Applied">The saved read position. For <c>assigned</c>: their number.</param>
/// <param name="SubjectId">Not used by these streams.</param>
/// <param name="Retrying">True while the stream keeps failing.</param>
/// <param name="Rereading">True while a projection reads its topics again from the start.</param>
public sealed record ProgressStream(string Source, long Pending, long Applied, string? SubjectId, bool Retrying, bool Rereading);

/// <summary>The state of every stream of the progress hub, and one event when any of them changed.</summary>
public class ConsumptionProgress(
    IUseCaseProjectionProgress useCases,
    IAccessProjectionProgress access,
    IGraphProjectionProgress graph)
{
    /// <summary>Raised after a stream changed, on the thread that changed it; a handler returns at once.</summary>
    public event EventHandler? Changed
    {
        add
        {
            useCases.Changed += value;
            access.Changed += value;
            graph.Changed += value;
        }
        remove
        {
            useCases.Changed -= value;
            access.Changed -= value;
            graph.Changed -= value;
        }
    }

    public IReadOnlyList<ProgressStream> Snapshot()
    {
        var useCase = useCases.Current;
        var rights = access.Current;
        var state = graph.Current;
        return
        [
            new("useCases", useCase.Pending, useCase.Topics.Values.Sum(t => t.Position), null, useCase.LastError is not null, useCase.Rebuilding),
            new("rights", rights.Pending, rights.Topics.Values.Sum(t => t.Position), null, rights.LastError is not null, rights.Rebuilding),
            new("graph", state.Pending, state.Topics.Values.Sum(t => t.Position), null, state.LastError is not null, state.Rebuilding),
            new("assigned", state.Listed ? 0 : 1, state.UseCases.Count, null, false, false),
        ];
    }
}
