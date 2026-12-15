// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text.Json;
using Gaeco.IfcLite.Api.Options;
using Microsoft.Extensions.Options;

namespace Gaeco.IfcLite.Api.Storage;

public sealed record PresignedUrl(string Url, DateTimeOffset ExpiresAt);

/// <summary>The object a presigned URL names.</summary>
public sealed record PresignedObject(string Bucket, string ObjectKey);

public interface IPresignedUrlFactory
{
    /// <summary>A URL of <c>GET /api/files/{ticket}</c> on this service for one object, valid for the configured TTL.</summary>
    /// <param name="serviceUrl">This service's address as the browser reaches it.</param>
    /// <param name="bucket">The bucket of the object.</param>
    /// <param name="objectKey">The key of the object.</param>
    PresignedUrl Create(string serviceUrl, string bucket, string objectKey);

    /// <summary>The object of a ticket; null when the ticket was not signed by this service or has expired.</summary>
    PresignedObject? Open(string ticket);
}

/// <summary>
/// Signs tickets with a key of its own (HMAC-SHA256). A ticket names the bucket, the object and the
/// expiry, so the file endpoint needs no token: the viewer frame loads the model without credentials.
/// The key lives only in this process; after a restart a ticket is refused and the client asks for a
/// new one.
/// </summary>
public sealed class PresignedUrlFactory(IOptions<ObjectStorageOptions> options, TimeProvider clock) : IPresignedUrlFactory
{
    private readonly byte[] key = RandomNumberGenerator.GetBytes(32);

    private sealed record Ticket(string B, string K, long E);

    public PresignedUrl Create(string serviceUrl, string bucket, string objectKey)
    {
        var expiresAt = clock.GetUtcNow().AddSeconds(options.Value.UrlTtlSeconds);
        var payload = JsonSerializer.SerializeToUtf8Bytes(new Ticket(bucket, objectKey, expiresAt.ToUnixTimeSeconds()));
        var ticket = $"{Base64Url.EncodeToString(payload)}.{Base64Url.EncodeToString(HMACSHA256.HashData(key, payload))}";
        return new PresignedUrl($"{serviceUrl.TrimEnd('/')}/api/files/{ticket}", expiresAt);
    }

    public PresignedObject? Open(string ticket)
    {
        var dot = ticket.IndexOf('.');
        if (dot <= 0)
            return null;
        try
        {
            var payload = Base64Url.DecodeFromChars(ticket.AsSpan(0, dot));
            var signature = Base64Url.DecodeFromChars(ticket.AsSpan(dot + 1));
            if (!CryptographicOperations.FixedTimeEquals(signature, HMACSHA256.HashData(key, payload)))
                return null;
            var content = JsonSerializer.Deserialize<Ticket>(payload);
            if (content is null || DateTimeOffset.FromUnixTimeSeconds(content.E) < clock.GetUtcNow())
                return null;
            return new PresignedObject(content.B, content.K);
        }
        catch (Exception ex) when (ex is FormatException or JsonException)
        {
            return null;
        }
    }
}
