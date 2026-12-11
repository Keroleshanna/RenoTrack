using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RenoTrack.Domain.Entities;
using RenoTrack.Infrastructure.Identity;

namespace RenoTrack.Infrastructure.Persistence.Configurations;

/// <summary>
/// AssignedInspectorId gets a real FK to AspNetUsers as of Slice 15 (D44's deferral resolved —
/// the Users table now exists). Nullable (int?), matching the already-correct Domain property —
/// a Lead may have no assigned Inspector yet, before BR-13's ScheduleInspection auto-assignment.
/// </summary>
public sealed class LeadConfiguration : IEntityTypeConfiguration<Lead>
{
    public void Configure(EntityTypeBuilder<Lead> builder)
    {
        builder.ToTable("Leads");
        builder.HasKey(l => l.Id);

        // Lead's own constants, not repeated literals: the validator and the Domain guard read the
        // same values, so a request that passes validation always fits the column (Slice 7). The
        // numbers are unchanged, so this is not a schema change.
        builder.Property(l => l.Name).IsRequired().HasMaxLength(Lead.MaxNameLength);
        builder.Property(l => l.Phone).IsRequired(false).HasMaxLength(Lead.MaxPhoneLength);
        builder.Property(l => l.Email).IsRequired(false).HasMaxLength(Lead.MaxEmailLength);
        builder.Property(l => l.Address).HasMaxLength(Lead.MaxAddressLength);
        builder.Property(l => l.Notes).HasMaxLength(Lead.MaxNotesLength);

        // ERD.md: Source/Status stored as string enums for readability in raw SQL during support/debugging.
        builder.Property(l => l.Source).HasConversion<string>().HasMaxLength(20);
        //
        // Status is also the optimistic-concurrency token (D120). Every Lead transition is a guard
        // that reads Status and then writes it, so the token sits on the guarded column: the second
        // of two writers matches no row, its whole batch rolls back, and UnitOfWork reports a 409.
        // No counter is needed, because a Lead never returns to an earlier status. A counter would
        // also let a contact edit make a customer's simultaneous decision fail.
        builder.Property(l => l.Status).HasConversion<string>().HasMaxLength(30).IsConcurrencyToken();

        builder.Property(l => l.DisqualificationReason).HasConversion<string>().HasMaxLength(30);

        builder.Property(l => l.CreatedAt).IsRequired();

        builder.HasOne<ApplicationUser>()
            .WithMany()
            .HasForeignKey(l => l.AssignedInspectorId)
            .OnDelete(DeleteBehavior.Restrict);

        // ERD.md §3: pipeline filtering (SRS FR-2.4).
        builder.HasIndex(l => new { l.Status, l.AssignedInspectorId });
    }
}
