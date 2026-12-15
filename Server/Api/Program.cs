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
using FastEndpoints.Swagger;
using Gaeco.IfcLite.Api.Data;
using Gaeco.IfcLite.Api.Extensions;
using Gaeco.IfcLite.Api.Hubs;
using Gaeco.IfcLite.Api.Options;
using Gaeco.IfcLite.Api.Services;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((context, logger) => logger
    .ReadFrom.Configuration(context.Configuration)
    .Enrich.FromLogContext()
    .WriteTo.Console(outputTemplate: "[{Timestamp:HH:mm:ss} {Level:u3}] {SourceContext}: {Message:lj}{NewLine}{Exception}"));

// The service's Keycloak client: without it neither Kafka nor the tokens of its plugins are accepted.
var clientId = AppClient.Id(builder.Configuration);
AppClient.Secret(builder.Configuration);

builder.Services.AddOptions<KeycloakOptions>().Bind(builder.Configuration.GetSection(KeycloakOptions.SectionName))
    .PostConfigure(o => o.Audience ??= clientId).ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<KafkaOptions>().Bind(builder.Configuration.GetSection(KafkaOptions.SectionName))
    .PostConfigure(o => o.UseAppClient(builder.Configuration)).ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<PostgresOptions>().Bind(builder.Configuration.GetSection(PostgresOptions.SectionName)).ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<ObjectStorageOptions>().Bind(builder.Configuration.GetSection(ObjectStorageOptions.SectionName)).ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<FileReferenceOptions>().Bind(builder.Configuration.GetSection(FileReferenceOptions.SectionName));
builder.Services.AddOptions<ViewerOptions>().Bind(builder.Configuration.GetSection(ViewerOptions.SectionName));

builder.Services.AddFastEndpoints();
if (builder.Environment.IsDevelopment())
    builder.Services.SwaggerDocument(o =>
    {
        o.ShortSchemaNames = true;
        o.DocumentSettings = s => s.Title = "IFClite Service";
    });

// The plugins run inside the PluginHost origin; the token is the only credential.
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));
builder.Services.AddKeycloakAuthentication(builder.Environment);
var kafka = builder.Configuration.GetSection(KafkaOptions.SectionName).Get<KafkaOptions>()?.UseAppClient(builder.Configuration)
    ?? throw new InvalidOperationException("The Kafka section is missing.");
builder.Services.AddGraphProjections(kafka);
builder.Services.AddPresigning();

// Tells the client how far the projections are behind, so that it can show that data is still arriving.
builder.Services.AddSignalR();
builder.Services.AddSingleton<ConsumptionProgress>();
builder.Services.AddHostedService<ProgressBroadcastWorker>();
builder.Services.AddHealthChecks();

var app = builder.Build();

var forwarded = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedHost | ForwardedHeaders.XForwardedProto };
forwarded.KnownIPNetworks.Clear();
forwarded.KnownProxies.Clear();
app.UseForwardedHeaders(forwarded);

app.UseSerilogRequestLogging();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

var requireAuthentication = app.Services.GetRequiredService<IOptions<KeycloakOptions>>().Value.RequireAuthentication;
app.UseFastEndpoints(c =>
{
    c.Endpoints.RoutePrefix = "api";
    c.Endpoints.ShortNames = true;
    c.Errors.UseProblemDetails();
    c.Serializer.Options.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter(System.Text.Json.JsonNamingPolicy.CamelCase));
    c.Endpoints.Configurator = ep =>
    {
        if (!requireAuthentication)
            ep.AllowAnonymous();
    };
});

if (app.Environment.IsDevelopment())
    app.UseSwaggerGen();

app.MapHealthChecks("/health").AllowAnonymous();

// Unauthenticated by design, see ProgressHub.
app.MapHub<ProgressHub>("/hubs/progress").AllowAnonymous();

if (!app.Environment.IsEnvironment("Testing"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<IfcLiteDbContext>().Database.MigrateAsync();
}

await app.RunAsync();

public partial class Program;
