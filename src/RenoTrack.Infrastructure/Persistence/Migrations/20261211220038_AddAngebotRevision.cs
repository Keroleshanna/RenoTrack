using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RenoTrack.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddAngebotRevision : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "RevisesAngebotId",
                table: "Angebote",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RevisesAngebotNumber",
                table: "Angebote",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SupersededByAngebotId",
                table: "Angebote",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SupersededByAngebotNumber",
                table: "Angebote",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "RevisesAngebotId",
                table: "Angebote");

            migrationBuilder.DropColumn(
                name: "RevisesAngebotNumber",
                table: "Angebote");

            migrationBuilder.DropColumn(
                name: "SupersededByAngebotId",
                table: "Angebote");

            migrationBuilder.DropColumn(
                name: "SupersededByAngebotNumber",
                table: "Angebote");
        }
    }
}
