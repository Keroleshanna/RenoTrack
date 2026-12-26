using RenoTrack.Application.Dashboard.Board;

namespace RenoTrack.Application.Dashboard;

/// <summary>The open work behind the station board (<b>D162</b>).</summary>
/// <remarks>
/// Slim rows of open work only, in a fixed number of statements. Completed, paid, rejected and
/// disqualified records are left out in SQL, so the read grows with what the company is busy with and
/// not with its history. Placing the rows is <see cref="BoardRules"/>' part and never this interface's.
/// </remarks>
public interface IBoardQueries
{
    /// <param name="inspectorId">
    /// <c>null</c> for an Admin. Otherwise the Inspector's own visits, Leads and Angebote, the Projects of
    /// their Leads (D150), and no invoices (PermissionMatrix.md §5).
    /// </param>
    Task<BoardFacts> GetFactsAsync(int? inspectorId, CancellationToken cancellationToken);
}
