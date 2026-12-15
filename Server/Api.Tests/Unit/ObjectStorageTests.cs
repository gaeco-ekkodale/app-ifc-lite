// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using Gaeco.IfcLite.Api.Options;
using Gaeco.IfcLite.Api.Storage;

namespace Gaeco.IfcLite.Api.Tests.Unit;

/// <summary>
/// Optional check against a real S3 (gaeco-s3/SeaweedFS): the service opens an object at the S3 address.
/// Runs only when IFCLITE_S3_IT_URL is set, e.g.
///   IFCLITE_S3_IT_URL=http://127.0.0.1:8333 IFCLITE_S3_IT_KEY=gaecoadmin IFCLITE_S3_IT_SECRET=gaecoadmin dotnet test
/// </summary>
public class ObjectStorageTests
{
    private static string? Env(string name) => Environment.GetEnvironmentVariable(name) is { Length: > 0 } v ? v : null;

    [Fact]
    public async Task The_service_reads_an_object_and_knows_a_missing_one()
    {
        var url = Env("IFCLITE_S3_IT_URL");
        if (url is null)
            return; // not configured: nothing to check against

        var options = new ObjectStorageOptions
        {
            ServiceUrl = url,
            AccessKey = Env("IFCLITE_S3_IT_KEY") ?? "gaecoadmin",
            SecretKey = Env("IFCLITE_S3_IT_SECRET") ?? "gaecoadmin",
        };
        using var storage = new S3ObjectStorage(Microsoft.Extensions.Options.Options.Create(options));
        var bucket = Env("IFCLITE_S3_IT_BUCKET") ?? "ifc-files";

        await using (var stored = await storage.OpenAsync(bucket, Env("IFCLITE_S3_IT_OBJECT") ?? "uc/building/upload/spike.ifc", CancellationToken.None))
        {
            stored.ShouldNotBeNull();
            (await new StreamReader(stored.Content).ReadToEndAsync()).ShouldStartWith("ISO-10303-21");
        }

        (await storage.OpenAsync(bucket, $"missing/{Guid.NewGuid()}.ifc", CancellationToken.None)).ShouldBeNull();
    }
}
