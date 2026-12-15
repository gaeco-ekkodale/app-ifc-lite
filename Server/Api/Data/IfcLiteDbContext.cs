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
using Microsoft.EntityFrameworkCore;

namespace Gaeco.IfcLite.Api.Data;

/// <summary>
/// The service's database. It holds only the projections of the use cases, the graph of their state
/// topics and the access rights; the packages write them, the service only queries them.
/// </summary>
public sealed class IfcLiteDbContext(DbContextOptions<IfcLiteDbContext> options) : DbContext(options)
{
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyUseCaseProjection(tablePrefix: "usecase_");
        modelBuilder.ApplyGraphProjection(tablePrefix: "graph_");
        modelBuilder.ApplyAccessProjection(tablePrefix: "access_");
    }
}
