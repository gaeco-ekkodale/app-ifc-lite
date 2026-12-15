// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using Gaeco.IfcLite.Api.FileReferences;
using Gaeco.IfcLite.Api.Options;
using Gaeco.IfcLite.Api.Storage;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Gaeco.IfcLite.Api.Tests.Unit;

public class PresignServiceTests
{
    internal const string FileNode = "7f1c3a52-0000-4000-8000-000000000001";
    internal static readonly Guid UseCase = Guid.Parse("3fa85f64-5717-4562-b3fc-2c963f66afa6");

    internal static FileReference FileReference(
        string classification = FileReferenceVocabulary.IfcFileResource,
        string bucket = "ifc-files",
        string objectKey = "uc/building/upload/model.ifc") =>
        new(FileNode, classification, bucket, objectKey, "abc", "Architektur.ifc", "application/x-step", "ifc");

    /// <summary>The graph as one user sees it: the file reference in one use case, or nothing.</summary>
    private sealed class FakeLookup(FileReference? reference) : IFileReferenceLookup
    {
        public Task<FileReference?> FindAsync(Guid useCaseId, string fileNodeId, CancellationToken cancellationToken) =>
            Task.FromResult(useCaseId == UseCase && reference?.NodeId == fileNodeId ? reference : null);
    }

    private sealed class FakePresigner : IPresignedUrlFactory
    {
        public List<(string Bucket, string Key)> Calls { get; } = [];

        public PresignedUrl Create(string serviceUrl, string bucket, string objectKey)
        {
            Calls.Add((bucket, objectKey));
            return new PresignedUrl($"{serviceUrl}/api/files/ticket", DateTimeOffset.UnixEpoch);
        }

        public PresignedObject? Open(string ticket) => null;
    }

    private static PresignService Service(IFileReferenceLookup lookup, IPresignedUrlFactory presigner) =>
        new(lookup, presigner,
            Microsoft.Extensions.Options.Options.Create(new FileReferenceOptions()),
            Microsoft.Extensions.Options.Options.Create(new ObjectStorageOptions { ServiceUrl = "http://gaeco-s3:8333", AccessKey = "a", SecretKey = "s" }),
            NullLogger<PresignService>.Instance);

    [Fact]
    public async Task Readable_file_reference_gets_a_url_for_its_own_object()
    {
        var presigner = new FakePresigner();

        var result = await Service(new FakeLookup(FileReference()), presigner).PresignAsync(UseCase, FileNode, "https://ifclite.example", CancellationToken.None);

        result.Outcome.ShouldBe(PresignOutcome.Issued);
        presigner.Calls.ShouldBe([("ifc-files", "uc/building/upload/model.ifc")]);
        result.FileReference!.FileName.ShouldBe("Architektur.ifc");
        result.FileReference.MediaType.ShouldBe("application/x-step");
    }

    [Fact]
    public async Task Node_the_user_may_not_read_gets_no_url()
    {
        var presigner = new FakePresigner();

        var result = await Service(new FakeLookup(null), presigner).PresignAsync(UseCase, FileNode, "https://ifclite.example", CancellationToken.None);

        result.Outcome.ShouldBe(PresignOutcome.NotFound);
        presigner.Calls.ShouldBeEmpty();
    }

    [Fact]
    public async Task Node_of_another_use_case_gets_no_url()
    {
        var presigner = new FakePresigner();

        var result = await Service(new FakeLookup(FileReference()), presigner).PresignAsync(Guid.NewGuid(), FileNode, "https://ifclite.example", CancellationToken.None);

        result.Outcome.ShouldBe(PresignOutcome.NotFound);
        presigner.Calls.ShouldBeEmpty();
    }

    [Fact]
    public async Task Other_classification_is_not_presigned()
    {
        var presigner = new FakePresigner();
        var reference = FileReference(classification: "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/IfcWall");

        var result = await Service(new FakeLookup(reference), presigner).PresignAsync(UseCase, FileNode, "https://ifclite.example", CancellationToken.None);

        result.Outcome.ShouldBe(PresignOutcome.NotAFileReference);
        presigner.Calls.ShouldBeEmpty();
    }

    [Theory]
    [InlineData("ressources", "a.ifc")]
    [InlineData("ifc-files", "")]
    [InlineData("ifc-files", "../secret")]
    [InlineData("ifc-files", "/abs")]
    public async Task Object_outside_the_allowed_bucket_or_with_odd_key_is_not_presigned(string bucket, string key)
    {
        var presigner = new FakePresigner();

        var result = await Service(new FakeLookup(FileReference(bucket: bucket, objectKey: key)), presigner)
            .PresignAsync(UseCase, FileNode, "https://ifclite.example", CancellationToken.None);

        result.Outcome.ShouldBe(PresignOutcome.NotAFileReference);
        presigner.Calls.ShouldBeEmpty();
    }
}
