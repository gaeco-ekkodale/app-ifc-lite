// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

using System.Text.Json;

namespace Gaeco.IfcLite.Api.Graph;

/// <summary>The values of a projected node (<c>property_values</c>, JSON: property identifier → string or null).</summary>
public static class GraphValues
{
    /// <summary>The values of a node; a property with <c>null</c> ("explicitly empty") or a non-string value maps to null.</summary>
    public static Dictionary<string, string?> Parse(string? json)
    {
        var values = new Dictionary<string, string?>(StringComparer.Ordinal);
        if (string.IsNullOrWhiteSpace(json))
            return values;
        using var document = JsonDocument.Parse(json);
        if (document.RootElement.ValueKind != JsonValueKind.Object)
            return values;
        foreach (var property in document.RootElement.EnumerateObject())
            values[property.Name] = property.Value.ValueKind == JsonValueKind.String ? property.Value.GetString() : null;
        return values;
    }

    /// <summary>
    /// The first non-empty value whose property identifier has one of the local names, compared
    /// case-insensitively, among the properties <paramref name="mayRead"/> allows.
    /// </summary>
    public static string? ByLocalName(IReadOnlyDictionary<string, string?> values, Func<string, bool> mayRead, params string[] names)
    {
        foreach (var name in names)
        {
            foreach (var (property, value) in values)
            {
                if (!string.IsNullOrWhiteSpace(value)
                    && string.Equals(LocalName(property), name, StringComparison.OrdinalIgnoreCase)
                    && mayRead(property))
                    return value.Trim();
            }
        }
        return null;
    }

    /// <summary>The part of an IRI after the last <c>#</c> or <c>/</c>; a plain name stays as it is.</summary>
    public static string LocalName(string? iri)
    {
        if (string.IsNullOrEmpty(iri))
            return string.Empty;
        var cut = Math.Max(iri.LastIndexOf('#'), iri.LastIndexOf('/'));
        return cut >= 0 ? iri[(cut + 1)..] : iri;
    }
}
