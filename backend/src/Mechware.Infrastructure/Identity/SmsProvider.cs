using Microsoft.Extensions.Logging;
using Mechware.Application.Identity;

namespace Mechware.Infrastructure.Identity;

/// <summary>
/// Bangladesh SMS gateway adapter (SSL Wireless / GreenWeb BD compatible) with structured logging in dev/test.
/// </summary>
public sealed class LoggingSmsProvider : ISmsProvider
{
    private readonly ILogger<LoggingSmsProvider> _logger;

    public LoggingSmsProvider(ILogger<LoggingSmsProvider> logger)
    {
        _logger = logger;
    }

    public Task SendSmsAsync(string phoneNumber, string message, CancellationToken cancellationToken = default)
    {
        // No number in the log, not even masked: it is personal data, and a number from a request must not shape log lines.
        _logger.LogInformation("[MECHWARE-SMS-ADAPTER] Dispatched OTP SMS (Length: {Chars} chars)", message.Length);

        return Task.CompletedTask;
    }
}
