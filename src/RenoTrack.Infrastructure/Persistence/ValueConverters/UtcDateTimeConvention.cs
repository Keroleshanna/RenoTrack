using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Infrastructure.Persistence.ValueConverters;

/// <summary>
/// Marks every stored instant as UTC when it is read (<b>D124</b>).
/// </summary>
/// <remarks>
/// <para>
/// SQL Server's <c>datetime2</c> keeps no kind, so a value written as UTC came back as
/// <see cref="DateTimeKind.Unspecified"/> and was serialised without a <c>Z</c>. A browser reads such
/// a string as local time, and every "created at", "sent at" and photo time was shown one or two hours
/// early.
/// </para>
/// <para>
/// <b>Opt-out, not opt-in.</b> A new <see cref="DateTime"/> column is an instant unless it is listed in
/// <see cref="CalendarValues"/>, because forgetting the entry then shows a wrong hour on a date
/// field, which is visible, instead of a wrong hour on a timestamp, which was not.
/// </para>
/// <para>
/// Only the .NET value changes. The column type, the stored bytes and the comparison in SQL are the
/// same, so there is no migration.
/// </para>
/// </remarks>
internal static class UtcDateTimeConvention
{
    /// <summary>Wall-clock and calendar values: they have no zone and must never be given one.</summary>
    private static readonly HashSet<(Type Entity, string Property)> CalendarValues =
    [
        (typeof(Inspection), nameof(Inspection.ScheduledAt)), // D121: a local appointment time.
        (typeof(Invoice), nameof(Invoice.DueDate)),
        (typeof(Payment), nameof(Payment.PaidAt)),
    ];

    private static readonly ValueConverter<DateTime, DateTime> Converter = new(
        value => value,
        value => DateTime.SpecifyKind(value, DateTimeKind.Utc));

    public static void Apply(ModelBuilder modelBuilder)
    {
        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entity.GetProperties())
            {
                if ((property.ClrType == typeof(DateTime) || property.ClrType == typeof(DateTime?))
                    && !CalendarValues.Contains((entity.ClrType, property.Name)))
                {
                    property.SetValueConverter(Converter);
                }
            }
        }
    }
}
