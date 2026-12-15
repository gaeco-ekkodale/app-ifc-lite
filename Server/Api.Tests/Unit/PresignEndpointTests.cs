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
using System.Net.Http.Json;
using Gaeco.IfcLite.Api.Endpoints;
using Gaeco.IfcLite.Api.FileReferences;
using Gaeco.IfcLite.Api.Storage;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;

namespace Gaeco.IfcLite.Api.Tests.Unit;

/// <summary>The HTTP surface of the presign endpoint with a fake graph (test T1, BR-04). Authentication is
/// switched off here, and no projection runs: the graph answers as one user would see it.</summary>
public class PresignEndpointTests : IClassFixture<PresignEndpointTests.Factory>
{
    public sealed class Factory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("KEYCLOAK_CLIENT_ID", "app-ifc-lite");
            builder.UseSetting("KEYCLOAK_CLIENT_SECRET", "secret");
            builder.UseSetting("Kafka:Address", "kafka.invalid:9092");
            builder.UseSetting("Database:User", "ifclite");
            builder.UseSetting("Database:Password", "ifclite");
            builder.UseSetting("Keycloak:ServerUrl", "http://keycloak.invalid");
            builder.UseSetting("Keycloak:RequireAuthentication", "false");
            builder.UseSetting("ObjectStorage:ServiceUrl", "http://s3.invalid:8333");
            builder.UseSetting("ObjectStorage:AccessKey", "AKIA");
            builder.UseSetting("ObjectStorage:SecretKey", "secret");
            builder.UseSetting("Viewer:ViewerUrl", "https://viewer.example/");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IHostedService>();
                services.RemoveAll<IFileReferenceLookup>();
                services.AddSingleton<IFileReferenceLookup, OneFileReference>();
                services.RemoveAll<IObjectStorage>();
                services.AddSingleton<IObjectStorage, OneObject>();
            });
        }
    }

    /// <summary>The graph of the user: the one file reference in one use case.</summary>
    private sealed class OneFileReference : IFileReferenceLookup
    {
        public Task<FileReference?> FindAsync(Guid useCaseId, string fileNodeId, CancellationToken cancellationToken) =>
            Task.FromResult(useCaseId == PresignServiceTests.UseCase && fileNodeId == PresignServiceTests.FileNode
                ? PresignServiceTests.FileReference()
                : null);
    }

    /// <summary>The storage with the object of the file reference.</summary>
    private sealed class OneObject : IObjectStorage
    {
        public Task<StoredObject?> OpenAsync(string bucket, string objectKey, CancellationToken cancellationToken) =>
            Task.FromResult(bucket == "ifc-files" && objectKey == "uc/building/upload/model.ifc"
                ? new StoredObject(new MemoryStream("ISO-10303-21;"u8.ToArray()), 13)
                : null);
    }

    private readonly Factory factory;

    public PresignEndpointTests(Factory factory) => this.factory = factory;

    private async Task<HttpResponseMessage> Presign(string fileNodeId = PresignServiceTests.FileNode, Guid? useCaseId = null)
    {
        var client = factory.CreateClient();
        return await client.PostAsJsonAsync("/api/presign", new { useCaseId = useCaseId ?? PresignServiceTests.UseCase, fileNodeId });
    }

    [Fact]
    public async Task Reader_gets_a_url_of_the_service_that_loads_the_file_without_a_token()
    {
        using var response = await Presign();

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        var body = (await response.Content.ReadFromJsonAsync<PresignResponse>())!;
        body.Url.ShouldStartWith("http://localhost/api/files/");
        body.FileName.ShouldBe("Architektur.ifc");
        body.ExpiresAt.ShouldBeGreaterThan(DateTimeOffset.UtcNow);

        using var file = await factory.CreateClient().GetAsync(body.Url);
        file.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await file.Content.ReadAsStringAsync()).ShouldBe("ISO-10303-21;");
    }

    [Fact]
    public async Task A_file_url_with_a_changed_ticket_is_forbidden()
    {
        using var file = await factory.CreateClient().GetAsync("/api/files/eyJCIjoiaWZjLWZpbGVzIn0.AAAA");

        file.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Node_the_user_may_not_read_gets_no_url()
    {
        using var response = await Presign(useCaseId: Guid.NewGuid());

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await response.Content.ReadAsStringAsync()).ShouldNotContain("/api/files/");
    }

    [Fact]
    public async Task Missing_file_node_id_is_a_bad_request()
    {
        using var response = await Presign(" ");

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Config_is_public_and_carries_no_secret()
    {
        var client = factory.CreateClient();

        var config = (await client.GetFromJsonAsync<ClientConfig>("/api/config"))!;

        config.ShouldBe(new ClientConfig("https://viewer.example"));
    }
}
