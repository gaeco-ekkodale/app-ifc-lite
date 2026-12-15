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
using System.Text;
using Gaeco.IfcLite.Api.Graph;
using Gaeco.IfcLite.Api.FileReferences;
using Gaeco.IfcLite.Api.Options;
using Gaeco.IfcLite.Api.Storage;
using Microsoft.Extensions.Logging.Abstractions;

namespace Gaeco.IfcLite.Api.Tests.Unit;

public class FileReferenceTests
{
    [Fact]
    public void Properties_are_found_by_local_name_case_insensitively_among_the_readable_ones()
    {
        var values = new Dictionary<string, string?>
        {
            ["https://example.org/other/Bucket"] = " ifc-files ",
            ["x#OBJECTKEY"] = "a/b.ifc",
            ["x#mediaType"] = "",
            ["x#etag"] = "secret-etag",
            ["x#Name"] = "Node name",
        };

        var reference = FileReference.FromValues("n1", FileReferenceVocabulary.IfcFileResource, values, property => property != "x#etag");

        reference.Bucket.ShouldBe("ifc-files");
        reference.ObjectKey.ShouldBe("a/b.ifc");
        reference.MediaType.ShouldBeNull();
        reference.Etag.ShouldBeNull();
        reference.FileName.ShouldBe("Node name");
    }

    [Theory]
    [InlineData("https://gaeco.ekkodale.com/ontology/mont#bucket", "bucket")]
    [InlineData("https://example.org/a/objectKey", "objectKey")]
    [InlineData("plain", "plain")]
    [InlineData(null, "")]
    public void LocalName_cuts_after_hash_or_slash(string? iri, string expected) =>
        GraphValues.LocalName(iri).ShouldBe(expected);
}

public class PresignedUrlFactoryTests
{
    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static PresignedUrlFactory Factory(Clock clock) =>
        new(Microsoft.Extensions.Options.Options.Create(new ObjectStorageOptions { ServiceUrl = "http://gaeco-s3:8333", AccessKey = "a", SecretKey = "s", UrlTtlSeconds = 120 }), clock);

    private static string TicketOf(PresignedUrl url) => url.Url[(url.Url.LastIndexOf('/') + 1)..];

    [Fact]
    public void A_url_points_to_the_file_endpoint_of_the_service_and_names_its_object_until_it_expires()
    {
        var clock = new Clock(DateTimeOffset.UtcNow);
        var factory = Factory(clock);

        var url = factory.Create("https://ifclite.example/", "ifc-files", "uc/b/u/model.ifc");

        url.Url.ShouldStartWith("https://ifclite.example/api/files/");
        url.Url.ShouldNotContain("secret");
        url.ExpiresAt.ShouldBe(clock.Now.AddSeconds(120));
        factory.Open(TicketOf(url)).ShouldBe(new PresignedObject("ifc-files", "uc/b/u/model.ifc"));

        clock.Now = clock.Now.AddSeconds(121);
        factory.Open(TicketOf(url)).ShouldBeNull();
    }

    [Fact]
    public void A_changed_ticket_or_one_of_another_process_is_refused()
    {
        var clock = new Clock(DateTimeOffset.UtcNow);
        var ticket = TicketOf(Factory(clock).Create("https://ifclite.example", "ifc-files", "a.ifc"));
        var factory = Factory(clock);

        factory.Open(ticket).ShouldBeNull();
        var own = TicketOf(factory.Create("https://ifclite.example", "ifc-files", "a.ifc"));
        factory.Open(own.Replace('.', 'x')).ShouldBeNull();
        factory.Open("not-a-ticket").ShouldBeNull();
        factory.Open("@@@.@@@").ShouldBeNull();
    }
}
