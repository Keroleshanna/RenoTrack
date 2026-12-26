using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace RenoTrack.Website.PublicApi;

/// <summary>
/// The typed <c>HttpClient</c> behind <see cref="IPublicInvoiceClient"/> (Phase 14 Slice 3b, D114).
/// </summary>
/// <remarks>
/// <para>
/// <b>This class is the only place an invoice-related HTTP status becomes a customer outcome</b>,
/// exactly as <see cref="PublicAngebotClient"/> is for Angebote, and it follows that class's rules.
/// </para>
/// <para>
/// <b>The token is never logged.</b> Not in a success path, not in a failure path, not in an
/// exception message this class constructs. Failures are logged with the outcome and nothing that
/// identifies the link. <c>IHttpClientFactory</c>'s own request logging is removed where this client
/// is registered (<see cref="PublicApiClientRegistration"/>).
/// </para>
/// <para>
/// <b>Nothing the API returns in a body or header reaches the customer unchecked.</b> The read's
/// body is validated field by field. The document is read in full, bounded, and checked for its
/// declared type and its signature before a byte is returned. Its file name is re-derived through
/// <see cref="CustomerDocumentFileName"/>.
/// </para>
/// </remarks>
public sealed class PublicInvoiceClient(
    HttpClient httpClient,
    ILogger<PublicInvoiceClient> logger) : IPublicInvoiceClient
{
    /// <summary>Matches the API's serialization: enums as names, camelCase (D61).</summary>
    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    public async Task<CustomerInvoiceResult> GetInvoiceAsync(string token, CancellationToken cancellationToken)
    {
        // An empty token cannot identify a link, and sending it would request a different resource.
        if (string.IsNullOrWhiteSpace(token))
        {
            return CustomerInvoiceResult.NotFound();
        }

        try
        {
            // Escaped because what arrives is whatever was in the address bar, not necessarily a
            // token this system issued: a '/' or '?' must stay inside one path segment.
            using var response = await httpClient.GetAsync(
                $"api/v1/public/invoices/{Uri.EscapeDataString(token)}",
                cancellationToken);

            switch (response.StatusCode)
            {
                case HttpStatusCode.OK:
                    var wire = await response.Content.ReadFromJsonAsync<WireInvoice>(SerializerOptions, cancellationToken);
                    var invoice = wire?.ToCustomerInvoice();

                    if (invoice is null)
                    {
                        // A 200 the Website cannot make sense of means the two sides disagree about
                        // the contract: an outage, reported loudly, never a missing invoice.
                        logger.LogError(
                            "The public Invoice endpoint returned 200 with a body this Website could not read.");
                        return CustomerInvoiceResult.Unavailable();
                    }

                    return CustomerInvoiceResult.Available(invoice);

                case HttpStatusCode.NotFound:
                    return CustomerInvoiceResult.NotFound();

                case HttpStatusCode.Gone:
                    return CustomerInvoiceResult.Expired();

                // The API rejects only an empty token as malformed, which is refused above. A 400 here
                // is this side's fault and must not be shown as "your link is wrong".
                case HttpStatusCode.BadRequest:
                    logger.LogError("The public Invoice endpoint rejected this Website's request as malformed.");
                    return CustomerInvoiceResult.Unavailable();

                default:
                    logger.LogWarning("The public Invoice endpoint answered {StatusCode}.", (int)response.StatusCode);
                    return CustomerInvoiceResult.Unavailable();
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or JsonException)
        {
            logger.LogError(exception, "The public Invoice endpoint could not be reached.");
            return CustomerInvoiceResult.Unavailable();
        }
    }

    public Task<CustomerDocumentResult> GetInvoiceDocumentAsync(string token, CancellationToken cancellationToken) =>
        PublicDocumentReader.GetAsync(httpClient, logger, "invoices", token, "Rechnung.pdf", cancellationToken);

    /// <summary>
    /// The API's JSON, with every member nullable so a missing field can be told apart from a
    /// default. A 200 whose body lacks one is a contract mismatch, not a zero-euro invoice due on
    /// 1 January 0001 with no PDF.
    /// </summary>
    private sealed record WireInvoice(
        string? InvoiceNumber,
        string? CustomerName,
        CustomerInvoiceStatus? Status,
        decimal? NetAmount,
        decimal? VatAmount,
        decimal? GrossAmount,
        DateTime? DueDate,
        bool? DocumentAvailable)
    {
        public CustomerInvoice? ToCustomerInvoice() =>
            string.IsNullOrWhiteSpace(InvoiceNumber)
            || CustomerName is null
            || Status is null

            // JsonStringEnumConverter also accepts an integer, which can name no defined status.
            || !Enum.IsDefined(Status.Value)
            || NetAmount is null
            || VatAmount is null
            || GrossAmount is null
            || DueDate is null
            || DocumentAvailable is null
                ? null
                : new CustomerInvoice(
                    InvoiceNumber,
                    CustomerName,
                    Status.Value,
                    NetAmount.Value,
                    VatAmount.Value,
                    GrossAmount.Value,
                    DueDate.Value,
                    DocumentAvailable.Value);
    }
}
