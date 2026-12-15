// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.Security.Claims;
using Gaeco.Access.Projection;

namespace Gaeco.IfcLite.Api.Graph;

/// <summary>
/// What the calling user may read: the user groups of the <c>groups</c> claim, resolved against the
/// access projection, and their rights merged per use case. Scoped: one request asks once per use case.
/// </summary>
public sealed class UserRights(IAccessCatalog catalog, IHttpContextAccessor http)
{
    /// <summary>Written by the Keycloak group membership mapper, with full paths such as <c>/Planners</c>.</summary>
    public const string GroupsClaim = "groups";

    private IReadOnlyList<Guid>? _groups;
    private readonly Dictionary<(Guid, string), IReadOnlyList<PropertyAccessRight>> _rights = [];

    /// <summary>The ids of the user's groups that the projection knows.</summary>
    public async Task<IReadOnlyList<Guid>> GroupsAsync(CancellationToken cancellationToken)
    {
        if (_groups is not null)
            return _groups;
        var claims = http.HttpContext?.User.FindAll(GroupsClaim).Select(c => c.Value) ?? [];
        return _groups = await catalog.ResolveUserGroupIdsAsync(claims, cancellationToken);
    }

    /// <summary>The properties of the classification the user may read in the use case; empty: none.</summary>
    public async Task<IReadOnlyList<PropertyAccessRight>> PropertiesAsync(Guid useCaseId, string classification, CancellationToken cancellationToken)
    {
        if (_rights.TryGetValue((useCaseId, classification), out var rights))
            return rights;
        var groups = await GroupsAsync(cancellationToken);
        rights = groups.Count == 0 ? [] : await catalog.GetEffectiveRightsAsync(useCaseId, groups, classification, cancellationToken);
        return _rights[(useCaseId, classification)] = rights;
    }

    /// <summary>A node is visible to the user if the user has any right on its classification in the use case.</summary>
    public async Task<bool> CanReadAsync(Guid useCaseId, string classification, CancellationToken cancellationToken) =>
        (await PropertiesAsync(useCaseId, classification, cancellationToken)).Count > 0;
}
