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
using Microsoft.Extensions.Options;

namespace Gaeco.IfcLite.Api.FileReferences;

public enum PresignOutcome
{
    Issued,
    /// <summary>The node does not exist or the user may not read it - the two are indistinguishable on purpose.</summary>
    NotFound,
    /// <summary>The node is readable but no file reference (wrong class, no object, bucket not allowed).</summary>
    NotAFileReference,
}

public sealed record PresignResult(PresignOutcome Outcome, FileReference? FileReference = null, PresignedUrl? Url = null, string? Reason = null);

public interface IPresignService
{
    /// <param name="serviceUrl">This service's address as the browser reaches it; the URL points there.</param>
    Task<PresignResult> PresignAsync(Guid useCaseId, string fileNodeId, string serviceUrl, CancellationToken ct);
}

/// <summary>
/// The presign rule (UC-11 2.5 D3, BR-04/BR-05):
/// 1. read the node from the use case's graph with the rights of the calling user - that is the read-right check;
/// 2. it must be a file reference (configured classification) with bucket and object key;
/// 3. the bucket must be one of the allowed buckets (ifc-files) - the graph decides which object, never the caller;
/// 4. presign one GET of this service for that object with a short TTL (<c>GET /api/files/{ticket}</c>).
/// </summary>
public sealed class PresignService(
    IFileReferenceLookup fileReferences,
    IPresignedUrlFactory presigner,
    IOptions<FileReferenceOptions> fileReferenceOptions,
    IOptions<ObjectStorageOptions> storage,
    ILogger<PresignService> logger) : IPresignService
{
    public async Task<PresignResult> PresignAsync(Guid useCaseId, string fileNodeId, string serviceUrl, CancellationToken ct)
    {
        var reference = await fileReferences.FindAsync(useCaseId, fileNodeId, ct);
        if (reference is null)
            return new PresignResult(PresignOutcome.NotFound, Reason: "File reference not found or not readable.");

        if (!fileReferenceOptions.Value.ClassificationList().Contains(reference.ClassificationId, StringComparer.Ordinal))
            return Refuse(reference, $"Node is a {reference.ClassificationId}, not a file reference.");

        if (string.IsNullOrEmpty(reference.Bucket) || string.IsNullOrEmpty(reference.ObjectKey))
            return Refuse(reference, "File reference has no bucket or object key.");

        if (!storage.Value.AllowedBucketList().Contains(reference.Bucket, StringComparer.Ordinal))
            return Refuse(reference, $"Bucket '{reference.Bucket}' is not allowed.");

        if (reference.ObjectKey.Contains("..", StringComparison.Ordinal) || reference.ObjectKey.StartsWith('/'))
            return Refuse(reference, "Object key is not a plain key.");

        var url = presigner.Create(serviceUrl, reference.Bucket, reference.ObjectKey);
        logger.LogInformation("Presigned {Bucket}/{ObjectKey} of file reference {NodeId} until {ExpiresAt}",
            reference.Bucket, reference.ObjectKey, reference.NodeId, url.ExpiresAt);
        return new PresignResult(PresignOutcome.Issued, reference, url);
    }

    private PresignResult Refuse(FileReference reference, string reason)
    {
        logger.LogWarning("No presigned URL for node {NodeId}: {Reason}", reference.NodeId, reason);
        return new PresignResult(PresignOutcome.NotAFileReference, reference, Reason: reason);
    }
}
