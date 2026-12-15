// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.Reflection;
using Gaeco.Access.Projection;
using Gaeco.Graph.Contracts;
using Gaeco.Graph.Projection;
using Gaeco.UseCase.Projection;
using Gaeco.IfcLite.Api.Graph;
using Gaeco.IfcLite.Api.Services;
using Microsoft.AspNetCore.Http;

namespace Gaeco.IfcLite.Api.Tests.Unit;

/// <summary>Only the use cases assigned to the app (<see cref="IGraphProjectionProgress"/>) have a graph.</summary>
public class AssignedUseCaseTests
{
    private static readonly Guid Assigned = Guid.Parse("3fa85f64-5717-4562-b3fc-2c963f66afa6");
    private static readonly Guid Other = Guid.Parse("0b8e6a2c-1d3f-4e5a-9b7c-8d6e5f4a3b2c");

    /// <summary>Any call fails the test: a use case not assigned must not reach the projections.</summary>
    public class Untouched : DispatchProxy
    {
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) =>
            throw new InvalidOperationException($"{targetMethod?.Name} was called.");
    }

    /// <summary>A projection's progress at its defaults.</summary>
    public class Idle : DispatchProxy
    {
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) =>
            targetMethod!.Name == "get_Current" ? Activator.CreateInstance(targetMethod.ReturnType) : null;
    }

    private sealed class Progress(GraphProjectionProgress current) : IGraphProjectionProgress
    {
        public GraphProjectionProgress Current => current;

        public event EventHandler? Changed
        {
            add { }
            remove { }
        }
    }

    private static GraphProjectionProgress AssignedProgress(bool listed, params Guid[] useCases) => new()
    {
        Listed = listed,
        Topics = useCases.ToDictionary(GraphTopics.Current, _ => new GraphTopicProgress { CaughtUp = true }),
    };

    private static ModelGraph Graph() => new(
        DispatchProxy.Create<IGraphQueries, Untouched>(),
        DispatchProxy.Create<IUseCaseQueries, Untouched>(),
        new UserRights(DispatchProxy.Create<IAccessCatalog, Untouched>(), new HttpContextAccessor()),
        new Progress(AssignedProgress(true, Assigned)));

    [Fact]
    public async Task A_file_reference_of_a_use_case_not_assigned_is_not_found()
    {
        (await Graph().FindAsync(Other, "file-1", CancellationToken.None)).ShouldBeNull();
    }

    [Fact]
    public async Task An_element_of_a_use_case_not_assigned_is_not_found()
    {
        (await Graph().ElementAsync(Other, "2O2Fr$t4X7Zf8NOew3FLOH", null, CancellationToken.None)).ShouldBeNull();
    }

    [Fact]
    public async Task A_storey_of_a_use_case_not_assigned_has_no_elements()
    {
        (await Graph().StoreyGlobalIdsAsync(Other, "storey-1", CancellationToken.None)).ShouldBeEmpty();
    }

    [Fact]
    public void The_progress_reports_the_assigned_use_cases_and_whether_they_are_all_known()
    {
        var progress = new Progress(AssignedProgress(false, Assigned, Other));
        var streams = new ConsumptionProgress(
            DispatchProxy.Create<IUseCaseProjectionProgress, Idle>(),
            DispatchProxy.Create<IAccessProjectionProgress, Idle>(),
            progress).Snapshot();

        var assigned = streams.Single(s => s.Source == "assigned");
        assigned.Pending.ShouldBe(1);
        assigned.Applied.ShouldBe(2);
    }
}
