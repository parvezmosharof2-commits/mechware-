using FluentAssertions;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;

namespace Mechware.UnitTests.Catalog;

/// <summary>C1.8: the category move rules and the brand edit rules, without a database.</summary>
public sealed class TaxonomyRulesTests
{
    private static Category Root(string slug) => Category.CreateRoot(Guid.NewGuid(), slug, slug + " bn", slug);

    [Fact]
    public void MoveUnder_RewritesPathAndDepth_AndRebaseAfterMoveFixesTheDescendants()
    {
        var motors = Root("motors");
        var ac = Category.CreateChild(motors, Guid.NewGuid(), "AC", "এসি", "ac");
        var threePhase = Category.CreateChild(ac, Guid.NewGuid(), "3ph", "৩ফেজ", "three-phase");
        var drives = Root("drives");

        ac.MoveUnder(drives, subtreeHeight: 1);
        threePhase.RebaseAfterMove("root.motors.ac", ac.MaterializedPath, ac.Depth - 1);

        ac.ParentId.Should().Be(drives.Id);
        ac.MaterializedPath.Should().Be("root.drives.ac");
        threePhase.MaterializedPath.Should().Be("root.drives.ac.three-phase");
        threePhase.Depth.Should().Be(2);

        ac.MoveUnder(null, subtreeHeight: 1);
        ac.MaterializedPath.Should().Be("root.ac");
        ac.Depth.Should().Be(0);
        ac.ParentId.Should().BeNull();
    }

    [Fact]
    public void MoveUnder_RefusesItselfItsOwnSubtreeAndATreeDeeperThanThreeLevels()
    {
        var motors = Root("motors");
        var ac = Category.CreateChild(motors, Guid.NewGuid(), "AC", "এসি", "ac");
        var threePhase = Category.CreateChild(ac, Guid.NewGuid(), "3ph", "৩ফেজ", "three-phase");
        var drives = Root("drives");

        FluentActions.Invoking(() => motors.MoveUnder(motors, 2)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => motors.MoveUnder(threePhase, 2)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => drives.MoveUnder(threePhase, 0)).Should().Throw<ValidationException>().Which.Message.Should().Contain("levels");
        FluentActions.Invoking(() => ac.MoveUnder(drives, 2)).Should().Throw<ValidationException>("ac + its child under a root would be fine, but not 2 levels below it");
        motors.MaterializedPath.Should().Be("root.motors", "a refused move changes nothing");
    }

    [Fact]
    public void Rename_TrimsAndChecksLengths_AndEmptyDescriptionsBecomeNull()
    {
        var c = Root("pumps");
        c.Rename("  Pumps ", " পাম্প ", "  ", "বর্ণনা");
        c.NameEn.Should().Be("Pumps");
        c.NameBn.Should().Be("পাম্প");
        c.DescriptionEn.Should().BeNull();
        c.DescriptionBn.Should().Be("বর্ণনা");
        FluentActions.Invoking(() => c.Rename(new string('x', Category.MaxNameLength + 1), "ক", null, null)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => c.Rename("Pumps", "", null, null)).Should().Throw<ValidationException>();
    }

    [Theory]
    [InlineData("http://maker.example.com")]
    [InlineData("javascript:alert(1)")]
    [InlineData("https://")]
    [InlineData("/relative/path")]
    public void Brand_Update_AcceptsOnlyAnHttpsWebsite(string website)
    {
        var brand = new Brand(Guid.NewGuid(), "Maker", "maker", null, true);
        FluentActions.Invoking(() => brand.Update("Maker", "maker", website, null, null)).Should().Throw<ValidationException>();
        brand.Update("Maker Co", "maker-co", "https://maker.example.com", " About ", null);
        brand.WebsiteUrl.Should().Be("https://maker.example.com");
        brand.DescriptionEn.Should().Be("About");
        brand.Name.Should().Be("Maker Co");
    }
}
