// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using Gaeco.IfcLite.Api.Graph;

namespace Gaeco.IfcLite.Api.FileReferences;

/// <summary>
/// Vocabulary of the viewer-neutral file reference the IFC importer writes per IFC upload (UC-11 2.5,
/// AB#9953): <c>mont:IfcFileResource ⊑ mont:DigitalResource</c>, <c>mont:isAbout</c> → IfcProject.
/// Properties are matched by their local name, so the guideline may put them into any namespace.
/// </summary>
public static class FileReferenceVocabulary
{
    public const string Mont = "https://gaeco.ekkodale.com/ontology/mont#";
    public const string IfcFileResource = Mont + "IfcFileResource";
    public const string IsAbout = Mont + "isAbout";

    public const string Bucket = "bucket";
    public const string ObjectKey = "objectKey";
    public const string Etag = "etag";
    public const string FileName = "fileName";
    public const string MediaType = "mediaType";
    public const string SourceFormat = "sourceFormat";
    public const string ElementKeyScheme = "elementKeyScheme";
    public const string Name = "Name";

}

/// <summary>A file reference as far as the presign endpoint needs it.</summary>
public sealed record FileReference(
    string NodeId,
    string ClassificationId,
    string Bucket,
    string ObjectKey,
    string? Etag,
    string? FileName,
    string? MediaType,
    string? SourceFormat)
{
    /// <summary>
    /// Reads a file reference from the values of a projected node, among the properties the user may
    /// read. A property is found by the local name of its identifier, case-insensitively.
    /// </summary>
    public static FileReference FromValues(string nodeId, string classification, IReadOnlyDictionary<string, string?> values, Func<string, bool> mayRead)
    {
        string? Value(string name) => GraphValues.ByLocalName(values, mayRead, name);

        return new FileReference(
            nodeId,
            classification,
            Value(FileReferenceVocabulary.Bucket) ?? string.Empty,
            Value(FileReferenceVocabulary.ObjectKey) ?? string.Empty,
            Value(FileReferenceVocabulary.Etag),
            Value(FileReferenceVocabulary.FileName) ?? Value(FileReferenceVocabulary.Name),
            Value(FileReferenceVocabulary.MediaType),
            Value(FileReferenceVocabulary.SourceFormat));
    }
}

/// <summary>Finds a file reference in the graph of a use case, as far as the calling user may read it.</summary>
public interface IFileReferenceLookup
{
    /// <summary>The file reference; null when the node does not exist in the use case or the user may not read it.</summary>
    Task<FileReference?> FindAsync(Guid useCaseId, string fileNodeId, CancellationToken cancellationToken);
}
