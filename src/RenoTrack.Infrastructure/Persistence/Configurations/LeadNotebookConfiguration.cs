using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Infrastructure.Persistence.Configurations;

public sealed class LeadNotebookConfiguration : IEntityTypeConfiguration<LeadNotebook>
{
    public void Configure(EntityTypeBuilder<LeadNotebook> builder)
    {
        builder.ToTable("LeadNotebooks");
        builder.HasKey(n => n.Id);

        // One notebook per Lead. The index is what decides when two requests create it at once.
        builder.HasIndex(n => n.LeadId).IsUnique();

        builder.Property(n => n.Text).IsRequired().HasMaxLength(LeadNotebook.MaxTextLength);
        builder.Property(n => n.Version).IsRequired().IsConcurrencyToken();
        builder.Property(n => n.UpdatedAt);

        builder.HasOne<Lead>()
            .WithMany()
            .HasForeignKey(n => n.LeadId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasMany(n => n.Photos)
            .WithOne()
            .HasForeignKey("LeadNotebookId")
            .IsRequired()
            .OnDelete(DeleteBehavior.Cascade);

        builder.Navigation(n => n.Photos).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}

public sealed class NotebookPhotoConfiguration : IEntityTypeConfiguration<NotebookPhoto>
{
    public void Configure(EntityTypeBuilder<NotebookPhoto> builder)
    {
        builder.ToTable("NotebookPhotos");
        builder.HasKey(p => p.Id);

        builder.Property(p => p.FileUrl).IsRequired().HasMaxLength(1000);
        builder.Property(p => p.Caption).HasMaxLength(NotebookPhoto.MaxCaptionLength);
        builder.Property(p => p.UploadedAt).IsRequired();
    }
}
