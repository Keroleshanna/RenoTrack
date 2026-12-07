namespace RenoTrack.Api.ErrorHandling;

/// <summary>
/// Marks an endpoint whose 404 must not contain the requested id anywhere in the body (<b>D117</b>).
/// </summary>
/// <remarks>
/// <para>
/// The account 404 already had a fixed <c>detail</c> naming no id, but <c>instance</c> defaults to the
/// real request path, which carries the id on <c>/api/v1/users/{id}/…</c>. A marked endpoint's 404
/// publishes the route template instead. Found by browser QA, which reads the whole body; the API test
/// had only looked at <c>detail</c>.
/// </para>
/// <para>
/// It replaces <c>instance</c> only. The message stays the Application layer's own, so a message that
/// started naming an id would still be visible to the tests rather than masked here. Opt-in per action,
/// like <see cref="GenericConflictResponseAttribute"/>: every other endpoint keeps its real path.
/// </para>
/// </remarks>
[AttributeUsage(AttributeTargets.Method, AllowMultiple = false, Inherited = false)]
internal sealed class IdFreeNotFoundResponseAttribute : Attribute
{
    private const string ItemsKey = "RenoTrack.IdFreeNotFoundResponse";

    /// <summary>
    /// Records whether the matched endpoint carries this marker, while routing metadata still exists
    /// (see <see cref="RouteDiagnostics.Capture"/>).
    /// </summary>
    internal static void Capture(HttpContext httpContext)
    {
        if (httpContext.GetEndpoint()?.Metadata.GetMetadata<IdFreeNotFoundResponseAttribute>() is not null)
        {
            httpContext.Items[ItemsKey] = true;
        }
    }

    internal static bool AppliesTo(HttpContext httpContext) =>
        httpContext.Items.TryGetValue(ItemsKey, out var applies) && applies is true;
}
