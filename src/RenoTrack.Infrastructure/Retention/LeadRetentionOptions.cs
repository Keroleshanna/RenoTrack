namespace RenoTrack.Infrastructure.Retention;

/// <summary>Whether closed enquiries are erased (BR-17, <b>D165</b>).</summary>
/// <remarks>
/// Only the switch is configuration. The period is the company's rule and is a constant on the Lead, so a
/// typing mistake in a settings file cannot delete enquiries early.
/// </remarks>
public sealed class LeadRetentionOptions
{
    public const string SectionName = "LeadRetention";

    public bool Enabled { get; init; }
}
