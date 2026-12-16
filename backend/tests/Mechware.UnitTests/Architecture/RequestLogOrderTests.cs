using System.Runtime.CompilerServices;
using FluentAssertions;

namespace Mechware.UnitTests.Architecture;

/// <summary>
/// The request log line must be written outside the exception handler: inside it, a handled 404/409/422 passes the
/// request logger as an exception and is logged as "responded 500" (seen in the 2026-12-17 customer check), which would
/// make every handled refusal look like a server fault on a dashboard.
/// </summary>
public class RequestLogOrderTests
{
    private static string ProgramSource([CallerFilePath] string here = "") =>
        File.ReadAllText(Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "..", "src", "Mechware.Api", "Program.cs")));

    [Fact]
    public void Request_logging_wraps_the_exception_handler()
    {
        string source = ProgramSource();
        int logging = source.IndexOf("app.UseSerilogRequestLogging(", StringComparison.Ordinal);
        int handler = source.IndexOf("app.UseMiddleware<GlobalExceptionHandlingMiddleware>()", StringComparison.Ordinal);
        int correlation = source.IndexOf("app.UseMiddleware<CorrelationIdMiddleware>()", StringComparison.Ordinal);

        logging.Should().BePositive("Program.cs registers the request logger");
        handler.Should().BePositive("Program.cs registers the exception handler");
        logging.Should().BeLessThan(handler, "the request line must see the status the handler wrote, not the exception");
        correlation.Should().BeLessThan(logging, "the request line carries the correlation id");
    }
}
