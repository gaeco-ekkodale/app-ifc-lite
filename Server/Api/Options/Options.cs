// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.ComponentModel.DataAnnotations;
using Confluent.Kafka;

namespace Gaeco.IfcLite.Api.Options;

public class KeycloakOptions
{
    public const string SectionName = "Keycloak";

    /// <summary>Base URL used to fetch metadata and signing keys, e.g. <c>http://keycloak-server:8080</c>.</summary>
    [Required]
    public string ServerUrl { get; set; } = string.Empty;

    [Required]
    public string Realm { get; set; } = "gaeco";

    /// <summary>The expected token issuer. Empty: <see cref="RealmUrl"/>.</summary>
    public string? Authority { get; set; }

    /// <summary>Additional accepted issuers (comma separated).</summary>
    public string? AdditionalIssuers { get; set; }

    /// <summary>The client a token must name in <c>aud</c>: the service's own client (<see cref="AppClient.IdKey"/>).</summary>
    public string? Audience { get; set; }

    /// <summary>False only for tests and local experiments: every endpoint becomes anonymous.</summary>
    public bool RequireAuthentication { get; set; } = true;

    public string RealmUrl => $"{ServerUrl.TrimEnd('/')}/realms/{Realm}";

    public IEnumerable<string> ValidIssuers()
    {
        if (!string.IsNullOrWhiteSpace(Authority))
            yield return Authority.TrimEnd('/');
        yield return RealmUrl;
        foreach (var issuer in (AdditionalIssuers ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            yield return issuer.TrimEnd('/');
    }
}

/// <summary>The broker and the login of the service's client to it.</summary>
public class KafkaOptions
{
    public const string SectionName = "Kafka";

    /// <summary>Bootstrap servers (<c>KAFKA_ADDRESS</c>; locally <c>gaeco-broker:29092</c> in docker, <c>localhost:9092</c> from the host).</summary>
    [Required]
    public string Address { get; set; } = string.Empty;

    /// <summary>The Keycloak token endpoint: <c>&lt;keycloak&gt;/realms/&lt;realm&gt;/protocol/openid-connect/token</c>.</summary>
    public string? TokenEndpoint { get; set; }

    /// <summary>
    /// The service's Keycloak client (<see cref="AppClient.IdKey"/>), which it logs in to the broker with.
    /// The broker lets it read the <c>ekkodale.gaeco.*</c> topics and use only the consumer groups starting
    /// with this id.
    /// </summary>
    public string? ClientId { get; set; }

    /// <summary>The secret of <see cref="ClientId"/>, from <see cref="AppClient.SecretKey"/>.</summary>
    public string? ClientSecret { get; set; }

    /// <summary>Takes <see cref="ClientId"/> and <see cref="ClientSecret"/> from the service's client.</summary>
    public KafkaOptions UseAppClient(IConfiguration configuration)
    {
        ClientId = configuration[AppClient.IdKey];
        ClientSecret = configuration[AppClient.SecretKey];
        return this;
    }

    /// <summary>A consumer group of the service: the client id, a dot and the purpose.</summary>
    public string ConsumerGroup(string purpose) => $"{ClientId}.{purpose}";

    /// <summary>
    /// Adds the login to the broker: an access token of the client's service account with the scope
    /// <c>kafka</c>. Without a client id nothing is added (e.g. a test broker without login).
    /// </summary>
    public void ApplyLogin(ClientConfig config)
    {
        if (string.IsNullOrEmpty(ClientId))
            return;

        config.SecurityProtocol = SecurityProtocol.SaslPlaintext;
        config.SaslMechanism = SaslMechanism.OAuthBearer;
        config.SaslOauthbearerMethod = SaslOauthbearerMethod.Oidc;
        config.SaslOauthbearerTokenEndpointUrl = TokenEndpoint;
        config.SaslOauthbearerClientId = ClientId;
        config.SaslOauthbearerClientSecret = ClientSecret;
        config.SaslOauthbearerScope = "kafka";
    }
}

/// <summary>The service's own database: the projections of the use cases, the graph and the rights.</summary>
public class PostgresOptions
{
    public const string SectionName = "Database";

    public string Host { get; set; } = "localhost";

    [Range(1, 65535)]
    public int Port { get; set; } = 5432;

    [Required]
    public string Name { get; set; } = "ifclite";

    [Required]
    public string User { get; set; } = string.Empty;

    [Required]
    public string Password { get; set; } = string.Empty;

    public string ConnectionString =>
        $"Host={Host};Port={Port};Database={Name};Username={User};Password={Password}";
}

/// <summary>The file references of the IFC importer (UC-11, AB#9953).</summary>
public class FileReferenceOptions
{
    public const string SectionName = "FileReference";

    /// <summary>Classification identifiers a node must carry to be presigned (comma separated).</summary>
    public string Classifications { get; set; } = FileReferences.FileReferenceVocabulary.IfcFileResource;

    public IReadOnlyCollection<string> ClassificationList() =>
        Classifications.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

/// <summary>Object storage (gaeco-s3, SeaweedFS behind the S3 API). The credentials stay on the server and
/// should only be allowed to read the buckets in <see cref="AllowedBuckets"/> (BR-05).</summary>
public class ObjectStorageOptions
{
    public const string SectionName = "ObjectStorage";

    /// <summary>The S3 address inside the environment network (<c>S3_ADDRESS</c>), e.g. <c>http://gaeco-s3:8333</c>.</summary>
    [Required]
    public string ServiceUrl { get; set; } = string.Empty;

    [Required]
    public string AccessKey { get; set; } = string.Empty;

    [Required]
    public string SecretKey { get; set; } = string.Empty;

    public string Region { get; set; } = "us-east-1";

    /// <summary>Buckets a presigned URL may point into (comma separated). Default <c>ifc-files</c>.</summary>
    public string AllowedBuckets { get; set; } = "ifc-files";

    /// <summary>Lifetime of a presigned URL.</summary>
    [Range(30, 3600)]
    public int UrlTtlSeconds { get; set; } = 300;

    public IReadOnlyCollection<string> AllowedBucketList() =>
        AllowedBuckets.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

/// <summary>Public addresses for the client (<c>/api/config</c>).</summary>
public class ViewerOptions
{
    public const string SectionName = "Viewer";

    /// <summary>Origin of the static IFClite embed viewer (the embed-sdk frames <c>{ViewerUrl}/v1</c>).</summary>
    public string ViewerUrl { get; set; } = string.Empty;
}
