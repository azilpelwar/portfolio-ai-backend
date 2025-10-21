# Currency Converter Lambda Function

A comprehensive AWS Lambda function that provides real-time currency conversion capabilities with intelligent caching and fallback mechanisms. The function integrates with free exchange rate APIs and includes portfolio conversion features.

## Features

- **Real-Time Exchange Rates**: Fetches live rates from exchangerate-api.com (free, no API key required)
- **Fallback Support**: Optional integration with Fixer.io API as backup
- **Intelligent Caching**: 1-hour cache to minimize API calls and improve performance
- **Multiple Conversion Types**: Single conversions, batch conversions, and portfolio conversions
- **Multi-Currency Support**: USD, CAD, INR, EUR, GBP, JPY, AUD, CHF
- **Error Handling**: Graceful handling of API failures with cached data fallback
- **Rate Limiting**: Built-in protection against API abuse
- **Portfolio Integration**: Convert multiple currency amounts to a base currency

## Supported Currencies

| Currency | Code | Description |
|----------|------|-------------|
| US Dollar | USD | Base currency |
| Canadian Dollar | CAD | Canadian currency |
| Indian Rupee | INR | Indian currency |
| Euro | EUR | European currency |
| British Pound | GBP | UK currency |
| Japanese Yen | JPY | Japanese currency |
| Australian Dollar | AUD | Australian currency |
| Swiss Franc | CHF | Swiss currency |

## API Actions

### 1. Single Currency Conversion (`convert`)

Convert a single amount between two currencies.

**Input:**
```json
{
  "action": "convert",
  "fromCurrency": "USD",
  "toCurrency": "CAD",
  "amount": 100
}
```

**Output:**
```json
{
  "success": true,
  "action": "convert",
  "data": {
    "fromCurrency": "USD",
    "toCurrency": "CAD",
    "originalAmount": 100,
    "convertedAmount": 135.50,
    "exchangeRate": 1.355,
    "timestamp": "2024-01-15T10:30:00.000Z"
  },
  "timestamp": "2024-01-15T10:30:00.000Z",
  "cacheInfo": {
    "isCached": false,
    "lastUpdated": "2024-01-15T10:30:00.000Z",
    "cacheAge": 0
  }
}
```

### 2. Batch Currency Conversion (`convertBatch`)

Convert multiple amounts between different currency pairs.

**Input:**
```json
{
  "action": "convertBatch",
  "amounts": [
    {
      "fromCurrency": "USD",
      "toCurrency": "CAD",
      "amount": 100,
      "description": "US to Canadian"
    },
    {
      "fromCurrency": "EUR",
      "toCurrency": "USD",
      "amount": 50,
      "description": "Euro to US"
    }
  ]
}
```

**Output:**
```json
{
  "success": true,
  "action": "convertBatch",
  "data": {
    "conversions": [
      {
        "fromCurrency": "USD",
        "toCurrency": "CAD",
        "originalAmount": 100,
        "convertedAmount": 135.50,
        "exchangeRate": 1.355,
        "description": "US to Canadian"
      },
      {
        "fromCurrency": "EUR",
        "toCurrency": "USD",
        "originalAmount": 50,
        "convertedAmount": 54.25,
        "exchangeRate": 1.085,
        "description": "Euro to US"
      }
    ],
    "successful": 2,
    "failed": 0,
    "total": 2
  }
}
```

### 3. Get Exchange Rates (`getRates`)

Retrieve current exchange rates for a base currency.

**Input:**
```json
{
  "action": "getRates",
  "baseCurrency": "USD"
}
```

**Output:**
```json
{
  "success": true,
  "action": "getRates",
  "data": {
    "CAD": 1.355,
    "INR": 83.25,
    "EUR": 0.923,
    "GBP": 0.789,
    "JPY": 148.50,
    "AUD": 1.523,
    "CHF": 0.867
  }
}
```

### 4. Portfolio Conversion (`convertPortfolio`)

Convert multiple currency amounts to a base currency (useful for portfolio analysis).

**Input:**
```json
{
  "action": "convertPortfolio",
  "baseCurrency": "USD",
  "amounts": [
    {
      "currency": "USD",
      "amount": 5000,
      "description": "US Stocks"
    },
    {
      "currency": "CAD",
      "amount": 2500,
      "description": "Canadian Stocks"
    },
    {
      "currency": "INR",
      "amount": 100000,
      "description": "Indian Stocks"
    }
  ]
}
```

**Output:**
```json
{
  "success": true,
  "action": "convertPortfolio",
  "data": {
    "baseCurrency": "USD",
    "convertedAmounts": [
      {
        "originalCurrency": "USD",
        "baseCurrency": "USD",
        "originalAmount": 5000,
        "convertedAmount": 5000,
        "exchangeRate": 1,
        "description": "US Stocks"
      },
      {
        "originalCurrency": "CAD",
        "baseCurrency": "USD",
        "originalAmount": 2500,
        "convertedAmount": 1845.02,
        "exchangeRate": 0.738,
        "description": "Canadian Stocks"
      },
      {
        "originalCurrency": "INR",
        "baseCurrency": "USD",
        "originalAmount": 100000,
        "convertedAmount": 1201.20,
        "exchangeRate": 0.012,
        "description": "Indian Stocks"
      }
    ],
    "totalInBase": 8046.22,
    "successful": 3,
    "failed": 0,
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

## Usage Examples

### Basic Usage

```javascript
const { handler } = require('./index');

const event = {
  action: 'convert',
  fromCurrency: 'USD',
  toCurrency: 'CAD',
  amount: 100
};

const result = await handler(event);
```

### API Gateway Integration

```javascript
const event = {
  body: JSON.stringify({
    action: 'convertPortfolio',
    baseCurrency: 'USD',
    amounts: [
      { currency: 'USD', amount: 5000 },
      { currency: 'CAD', amount: 2500 },
      { currency: 'EUR', amount: 3000 }
    ]
  })
};

const result = await handler(event);
```

### Error Handling

```javascript
try {
  const result = await handler(event);
  if (result.statusCode === 200) {
    const data = JSON.parse(result.body);
    console.log('Conversion successful:', data.data);
  } else {
    console.error('Error:', JSON.parse(result.body));
  }
} catch (error) {
  console.error('Function execution failed:', error);
}
```

## Caching Strategy

The function implements intelligent caching to minimize API calls:

- **Cache TTL**: 1 hour (configurable)
- **Cache Key**: Base currency
- **Fallback**: Returns cached data with warning if API fails
- **Automatic Refresh**: Fetches fresh data when cache expires

### Cache Behavior

1. **First Request**: Fetches from API and caches results
2. **Subsequent Requests**: Uses cached data if valid
3. **Cache Expired**: Fetches fresh data and updates cache
4. **API Failure**: Returns cached data with warning (if available)

## Rate Limiting and Retry Logic

- **API Rate Limiting**: 1 second delay between API calls
- **Retry Attempts**: Maximum 3 retries for failed requests
- **Exponential Backoff**: Increased delays for rate limit errors
- **Fallback APIs**: Tries multiple data sources if primary fails

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `FIXER_API_KEY` | Optional Fixer.io API key for fallback | None |

## Error Handling

The function handles various error scenarios gracefully:

- **Invalid Input**: Missing or malformed request data
- **Unsupported Currencies**: Currency codes not in supported list
- **API Failures**: Network errors, timeouts, rate limits
- **Validation Errors**: Invalid amounts, missing fields

### Common Error Responses

```json
{
  "statusCode": 400,
  "body": {
    "error": "Missing required field: action",
    "validActions": ["convert", "convertBatch", "getRates", "convertPortfolio"]
  }
}
```

```json
{
  "statusCode": 500,
  "body": {
    "error": "Failed to perform currency conversion",
    "details": "Network timeout",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

## Testing

Run the comprehensive test suite:

```bash
cd src/functions/currency-converter
node test.js
```

The test suite covers:
- All API actions and input validation
- Individual function testing
- Caching functionality
- Error scenarios and edge cases
- Direct invocation vs API Gateway events

## Performance

- **Cold Start**: ~200-500ms (typical Lambda cold start)
- **Warm Execution**: ~50-200ms for typical requests
- **Cache Hit**: ~10-50ms (using cached rates)
- **Memory Usage**: 128MB (configurable)
- **Timeout**: 30 seconds (configurable)

## Security Considerations

- **No API Keys Required**: Primary API is free and public
- **Input Validation**: Comprehensive validation of all inputs
- **Error Sanitization**: Prevents sensitive information leakage
- **Rate Limiting**: Built-in protection against API abuse

## Integration with Portfolio System

This function is designed to work seamlessly with the portfolio system:

1. **Data Fetcher**: Convert stock prices to base currency
2. **Portfolio Analyzer**: Provide currency conversion for analysis
3. **Portfolio API**: Convert portfolio values for display

### Example Integration

```javascript
// Convert portfolio data to USD base
const portfolioData = await dataFetcher.handler({ stocks: stockList });
const convertedPortfolio = await currencyConverter.handler({
  action: 'convertPortfolio',
  baseCurrency: 'USD',
  amounts: portfolioData.data.holdings.map(holding => ({
    currency: holding.currency,
    amount: holding.value,
    description: holding.symbol
  }))
});

// Now all portfolio values are in USD
const totalValueUSD = convertedPortfolio.data.totalInBase;
```

## Troubleshooting

### Common Issues

1. **Rate Limiting**: Increase delays between API calls
2. **Cache Issues**: Check cache TTL and refresh logic
3. **API Failures**: Verify network connectivity and API status
4. **Memory Errors**: Increase memory allocation for complex requests

### Debug Mode

Enable detailed logging:

```javascript
console.log('Debug info:', {
  action: action,
  cacheStatus: isCacheValid(),
  apiResponse: response.data
});
```

## Contributing

When contributing to this function:

1. Maintain the existing API contract
2. Add comprehensive error handling
3. Include tests for new functionality
4. Update documentation for any changes
5. Follow the existing code style and patterns

## Future Enhancements

- **Redis Integration**: External caching for better performance
- **Historical Rates**: Support for historical exchange rate data
- **WebSocket Updates**: Real-time rate updates
- **Multiple API Sources**: Additional exchange rate providers
- **Rate Alerts**: Notifications for significant rate changes
