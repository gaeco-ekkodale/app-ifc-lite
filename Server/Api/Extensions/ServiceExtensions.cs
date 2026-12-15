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
using Gaeco.IfcLite.Api.Data;
using Gaeco.IfcLite.Api.FileReferences;
using Gaeco.IfcLite.Api.Graph;
using Gaeco.IfcLite.Api.Options;
using Gaeco.IfcLite.Api.Storage;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Gaeco.IfcLite.Api.Extensions;

public static class ServiceExtensions
{
    /// <summary>
    /// JWT bearer against Keycloak. Metadata/JWKS are fetched from <see cref="KeycloakOptions.ServerUrl"/>
    /// (reachable from the container), the issuer is checked against <see cref="KeycloakOptions.Authority"/>
    /// (what the browser-facing Keycloak writes into the token); the token must name the service's client
    /// (<see cref="KeycloakOptions.Audience"/>) in <c>aud</c>.
    /// </summary>
    public static IServiceCollection AddKeycloakAuthentication(this IServiceCollection services, IHostEnvironment environment)
    {
        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();

        services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IOptions<KeycloakOptions>>((bearer, keycloak) =>
            {
                var options = keycloak.Value;
                bearer.RequireHttpsMetadata = environment.IsProduction() && options.RealmUrl.StartsWith("https", StringComparison.OrdinalIgnoreCase);
                bearer.IncludeErrorDetails = true;
                bearer.MetadataAddress = $"{options.RealmUrl}/.well-known/openid-configuration";
                bearer.MapInboundClaims = false;
                bearer.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateAudience = true,
                    ValidAudience = options.Audience,
                    ValidateIssuer = true,
                    ValidIssuers = [.. options.ValidIssuers()],
                    ValidateIssuerSigningKey = true,
                    ValidateLifetime = true,
                    NameClaimType = "preferred_username",
                };
            });

        services.AddAuthorization();
        return services;
    }

    /// <summary>
    /// The projections the service reads into its own database: the use cases, the graph of the use cases
    /// assigned to the service's client and the access rights, each with the login of that client.
    /// </summary>
    public static IServiceCollection AddGraphProjections(this IServiceCollection services, KafkaOptions kafka)
    {
        services.AddDbContext<IfcLiteDbContext>((provider, builder) =>
            builder.UseNpgsql(provider.GetRequiredService<IOptions<PostgresOptions>>().Value.ConnectionString));

        services.AddUseCaseProjection<IfcLiteDbContext>(o =>
        {
            o.ConsumerGroup = kafka.ConsumerGroup("usecase");
            o.BootstrapServers = kafka.Address;
            o.ConfigureKafka = kafka.ApplyLogin;
        });

        services.AddGraphProjection<IfcLiteDbContext>(o =>
        {
            o.ConsumerGroup = kafka.ConsumerGroup("graph");
            o.BootstrapServers = kafka.Address;
            o.ConfigureKafka = kafka.ApplyLogin;
        });

        services.AddAccessProjection<IfcLiteDbContext>(o =>
        {
            o.ConsumerGroup = kafka.ConsumerGroup("access");
            o.BootstrapServers = kafka.Address;
            o.ConfigureKafka = kafka.ApplyLogin;
        });

        services.AddHttpContextAccessor();
        services.AddScoped<UserRights>();
        services.AddScoped<ModelGraph>();
        services.AddScoped<IFileReferenceLookup>(provider => provider.GetRequiredService<ModelGraph>());
        return services;
    }

    /// <summary>Presigner and the presign rule. The service writes nothing to the graph (BR-03).</summary>
    public static IServiceCollection AddPresigning(this IServiceCollection services)
    {
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<IPresignedUrlFactory, PresignedUrlFactory>();
        services.AddSingleton<IObjectStorage, S3ObjectStorage>();
        services.AddScoped<IPresignService, PresignService>();
        return services;
    }
}
