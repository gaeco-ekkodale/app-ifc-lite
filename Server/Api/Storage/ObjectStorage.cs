// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.Net;
using Amazon.Runtime;
using Amazon.S3;
using Gaeco.IfcLite.Api.Options;
using Microsoft.Extensions.Options;

namespace Gaeco.IfcLite.Api.Storage;

/// <summary>An object opened for reading.</summary>
public sealed record StoredObject(Stream Content, long? Length) : IAsyncDisposable
{
    public ValueTask DisposeAsync() => Content.DisposeAsync();
}

public interface IObjectStorage
{
    /// <summary>Opens the object as a stream; null when it does not exist.</summary>
    Task<StoredObject?> OpenAsync(string bucket, string objectKey, CancellationToken cancellationToken);
}

/// <summary>gaeco-s3 (SeaweedFS) at its address inside the environment network, path style.</summary>
public sealed class S3ObjectStorage : IObjectStorage, IDisposable
{
    private readonly AmazonS3Client client;

    public S3ObjectStorage(IOptions<ObjectStorageOptions> options)
    {
        var storage = options.Value;
        client = new AmazonS3Client(
            new BasicAWSCredentials(storage.AccessKey, storage.SecretKey),
            new AmazonS3Config
            {
                ServiceURL = storage.ServiceUrl.TrimEnd('/'),
                ForcePathStyle = true,
                AuthenticationRegion = storage.Region,
            });
    }

    public async Task<StoredObject?> OpenAsync(string bucket, string objectKey, CancellationToken cancellationToken)
    {
        try
        {
            var response = await client.GetObjectAsync(bucket, objectKey, cancellationToken);
            return new StoredObject(response.ResponseStream, response.ContentLength);
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public void Dispose() => client.Dispose();
}
