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
using Gaeco.IfcLite.Api.FileReferences;
using Gaeco.IfcLite.Api.Options;
using Microsoft.Extensions.Options;

namespace Gaeco.IfcLite.Api.Endpoints;

public sealed record PresignRequest(Guid UseCaseId, string FileNodeId);

public sealed record PresignResponse(
    string FileNodeId,
    string Url,
    DateTimeOffset ExpiresAt,
    string? FileName,
    string? Etag,
    string? MediaType,
    string? SourceFormat);

/// <summary>
/// <c>POST /api/presign {useCaseId, fileNodeId}</c>: a short-lived presigned GET for the IFC of a file reference,
/// only if the caller may read that file reference in the use case (UC-11 D3, BR-04).
/// 404 = not found or not readable (not distinguished), 422 = readable but not a presignable file reference.
/// </summary>
public sealed class PresignEndpoint(IPresignService presign) : Endpoint<PresignRequest, PresignResponse>
{
    public override void Configure()
    {
        Post("presign");
        Summary(s =>
        {
            s.Summary = "Presigned GET URL for the IFC of a file reference";
            s.Description = "Checks the read right of the caller's user groups on the file reference in the use case and returns a short-lived URL of this service that streams the file from gaeco-s3.";
        });
    }

    public override async Task HandleAsync(PresignRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.FileNodeId) || req.FileNodeId.Length > 200)
        {
            await Send.ResultAsync(TypedResults.Problem(statusCode: StatusCodes.Status400BadRequest, title: "fileNodeId is required."));
            return;
        }

        var serviceUrl = $"{HttpContext.Request.Scheme}://{HttpContext.Request.Host}{HttpContext.Request.PathBase}";
        var result = await presign.PresignAsync(req.UseCaseId, req.FileNodeId.Trim(), serviceUrl, ct);

        switch (result.Outcome)
        {
            case PresignOutcome.Issued:
                var reference = result.FileReference!;
                HttpContext.Response.Headers.CacheControl = "no-store";
                await Send.OkAsync(new PresignResponse(
                    reference.NodeId, result.Url!.Url, result.Url.ExpiresAt,
                    reference.FileName, reference.Etag, reference.MediaType, reference.SourceFormat), ct);
                return;
            case PresignOutcome.NotAFileReference:
                await Send.ResultAsync(TypedResults.Problem(statusCode: StatusCodes.Status422UnprocessableEntity, title: "Not a presignable file reference.", detail: result.Reason));
                return;
            default:
                await Send.NotFoundAsync(ct);
                return;
        }
    }
}

public sealed record ClientConfig(string ViewerUrl);

/// <summary><c>GET /api/config</c>: the public address of the IFClite viewer page for the wrapper (no secrets).</summary>
public sealed class GetConfigEndpoint(IOptions<ViewerOptions> viewer) : EndpointWithoutRequest<ClientConfig>
{
    public override void Configure()
    {
        Get("config");
        AllowAnonymous();
        Summary(s => s.Summary = "Origin of the IFClite viewer page for the IFClite client");
    }

    public override Task HandleAsync(CancellationToken ct) =>
        Send.OkAsync(new ClientConfig(viewer.Value.ViewerUrl.TrimEnd('/')), ct);
}
