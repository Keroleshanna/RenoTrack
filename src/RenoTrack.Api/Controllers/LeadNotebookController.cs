using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Notebooks.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Notebooks.Commands.AddNotebookPhoto;
using RenoTrack.Application.Notebooks.Commands.RemoveNotebookPhoto;
using RenoTrack.Application.Notebooks.Commands.SaveNotebookText;
using RenoTrack.Application.Notebooks.Dtos;
using RenoTrack.Application.Notebooks.Queries.GetLeadNotebook;
using RenoTrack.Application.Notebooks.Queries.GetNotebookPhoto;

namespace RenoTrack.Api.Controllers;

/// <summary>
/// The notebook of one Lead: free notes and pictures taken on site (FR-3.6, <b>D157</b>).
/// PermissionMatrix.md §2 — Admin <c>F</c>, Inspector <c>S</c> (Leads assigned to them).
/// </summary>
[ApiController]
[Route("api/v1/leads/{leadId:int}/notebook")]
[Authorize(Roles = $"{Roles.Admin},{Roles.Inspector}")]
[ProducesResponseType(StatusCodes.Status403Forbidden)]
[ProducesResponseType(StatusCodes.Status404NotFound)]
public sealed class LeadNotebookController(
    IQueryHandler<GetLeadNotebookQuery, LeadNotebookDto> getHandler,
    IQueryHandler<GetNotebookPhotoQuery, PhotoFile> getPhotoHandler,
    ICommandHandler<SaveNotebookTextCommand, LeadNotebookDto> saveTextHandler,
    ICommandHandler<AddNotebookPhotoCommand, NotebookPhotoDto> addPhotoHandler,
    ICommandHandler<RemoveNotebookPhotoCommand, LeadNotebookDto> removePhotoHandler) : ControllerBase
{
    private const long MultipartOverheadBytes = 64 * 1024;

    [HttpGet]
    [ProducesResponseType<LeadNotebookDto>(StatusCodes.Status200OK)]
    public async Task<IActionResult> Get(int leadId, CancellationToken cancellationToken) =>
        Ok(await getHandler.HandleAsync(
            new GetLeadNotebookQuery(leadId, RequestingInspectorId()), cancellationToken));

    [HttpPut]
    [ProducesResponseType<LeadNotebookDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SaveText(
        int leadId,
        SaveNotebookTextRequest request,
        CancellationToken cancellationToken) =>
        Ok(await saveTextHandler.HandleAsync(
            new SaveNotebookTextCommand(leadId, request.Text, request.ExpectedVersion, RequestingInspectorId()),
            cancellationToken));

    [HttpPost("photos")]
    [RequestSizeLimit(PhotoContent.MaxBytes + MultipartOverheadBytes)]
    [ProducesResponseType<NotebookPhotoDto>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<IActionResult> AddPhoto(
        int leadId,
        [FromForm] AddNotebookPhotoRequest request,
        CancellationToken cancellationToken)
    {
        await using var content = request.File.OpenReadStream();

        var photo = await addPhotoHandler.HandleAsync(
            new AddNotebookPhotoCommand(leadId, content, request.Caption, RequestingInspectorId()),
            cancellationToken);

        return StatusCode(StatusCodes.Status201Created, photo);
    }

    [HttpDelete("photos/{photoId:int}")]
    [ProducesResponseType<LeadNotebookDto>(StatusCodes.Status200OK)]
    public async Task<IActionResult> RemovePhoto(int leadId, int photoId, CancellationToken cancellationToken) =>
        Ok(await removePhotoHandler.HandleAsync(
            new RemoveNotebookPhotoCommand(leadId, photoId, RequestingInspectorId()), cancellationToken));

    [HttpGet("photos/{photoId:int}/file")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public Task<IActionResult> GetPhotoFile(int leadId, int photoId, CancellationToken cancellationToken) =>
        PictureAsync(leadId, photoId, thumbnail: false, cancellationToken);

    [HttpGet("photos/{photoId:int}/thumbnail")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public Task<IActionResult> GetPhotoThumbnail(int leadId, int photoId, CancellationToken cancellationToken) =>
        PictureAsync(leadId, photoId, thumbnail: true, cancellationToken);

    private async Task<IActionResult> PictureAsync(
        int leadId, int photoId, bool thumbnail, CancellationToken cancellationToken)
    {
        var photo = await getPhotoHandler.HandleAsync(
            new GetNotebookPhotoQuery(leadId, photoId, thumbnail, RequestingInspectorId()), cancellationToken);

        // Never kept by the browser, like the photos of a visit (D123).
        Response.Headers.CacheControl = "no-store";
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(photo.Content, photo.ContentType);
    }

    /// <summary>
    /// The Inspector whose scope applies, or null for an Admin. The narrower role first, then the
    /// privileged one explicitly, then refusal: "unrestricted" is never reached by falling through (CLAUDE.md §22).
    /// </summary>
    private int? RequestingInspectorId()
    {
        if (User.IsInRole(Roles.Inspector))
        {
            return int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)
                ? userId
                : throw new ForbiddenException("Authenticated principal has no usable subject claim.");
        }

        return User.IsInRole(Roles.Admin)
            ? null
            : throw new ForbiddenException("This account has no role that grants access to notebooks.");
    }
}
