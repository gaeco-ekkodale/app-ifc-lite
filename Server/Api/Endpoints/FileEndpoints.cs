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
using Gaeco.IfcLite.Api.Options;
using Gaeco.IfcLite.Api.Storage;
using Microsoft.Extensions.Options;

namespace Gaeco.IfcLite.Api.Endpoints;

public sealed class FileRequest
{
    public string Ticket { get; set; } = string.Empty;
}

/// <summary>
/// <c>GET /api/files/{ticket}</c>: the IFC of a presigned URL, streamed from gaeco-s3. No token: the
/// ticket is the credential (signed, short-lived, one object). 403 = no valid ticket, 404 = the object
/// is gone (a newer version of the upload replaced it).
/// </summary>
public sealed class GetFileEndpoint(IPresignedUrlFactory presigner, IObjectStorage storage, IOptions<ObjectStorageOptions> options)
    : Endpoint<FileRequest>
{
    public override void Configure()
    {
        Get("files/{ticket}");
        AllowAnonymous();
        Summary(s => s.Summary = "The IFC of a presigned URL, streamed from the object storage");
    }

    public override async Task HandleAsync(FileRequest req, CancellationToken ct)
    {
        var target = presigner.Open(req.Ticket);
        if (target is null || !options.Value.AllowedBucketList().Contains(target.Bucket, StringComparer.Ordinal))
        {
            await Send.ForbiddenAsync(ct);
            return;
        }

        await using var stored = await storage.OpenAsync(target.Bucket, target.ObjectKey, ct);
        if (stored is null)
        {
            await Send.NotFoundAsync(ct);
            return;
        }

        HttpContext.Response.Headers.CacheControl = "no-store";
        await Send.StreamAsync(stored.Content, fileLengthBytes: stored.Length, contentType: "application/x-step", cancellation: ct);
    }
}
