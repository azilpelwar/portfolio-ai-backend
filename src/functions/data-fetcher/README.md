# Data Fetcher Lambda Function

A comprehensive AWS Lambda function that integrates with Yahoo Finance API to fetch real-time stock data for multiple symbols across different exchanges and currencies.

## Features

- **Multi-Exchange Support**: Handles stocks from various exchanges (NYSE, NASDAQ, TSX, NSE, BSE, LSE, etc.)
- **Multi-Currency Support**: Automatically detects and handles USD, CAD, INR, EUR, GBP currencies
- **Real-Time Data**: Fetches current stock prices and performance metrics
- **Performance Metrics**: Daily and weekly price changes with percentage calculations
- **Rate Limiting**: Built-in rate limiting to respect API limits
- **Error Handling**: Comprehensive error handling for failed API calls
- **Batch Processing**: Efficiently processes multiple stocks in parallel batches

## API Endpoints

### Input Format

The function expects a JSON payload with the following structure:

```json
{
  "stocks": [
    {
      "symbol": "AAPL",
      "shares": 10
    },
    {
      "symbol": "SHOP.TO",
      "shares": 5
    },
    {
      "symbol": "INFY.NS",
      "shares": 100
    }
  ],
  "includePerformance": true
}
```

#### Parameters

- **stocks** (required): Array of stock objects
  - **symbol** (required): Stock symbol (e.g., "AAPL", "SHOP.TO", "INFY.NS")
  - **shares** (required): Number of shares (positive number)
- **includePerformance** (optional): Boolean to include daily/weekly performance data (default: true)

### Output Format

```json
{
  "statusCode": 200,
  "headers": {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  },
  "body": {
    "success": true,
    "data": {
      "holdings": [
        {
          "symbol": "AAPL",
          "shares": 10,
          "currentPrice": 175.43,
          "currency": "USD",
          "exchange": "NMS",
          "companyName": "Apple Inc.",
          "value": 1754.30,
          "performance": {
            "dailyChange": 2.15,
            "weeklyChange": 8.45,
            "dailyChangePercent": 1.24,
            "weeklyChangePercent": 5.06
          }
        }
      ],
      "totalValue": {
        "USD": 1754.30,
        "CAD": 1250.75,
        "INR": 45000.00
      },
      "performance": {
        "dailyChange": {
          "USD": 21.50,
          "CAD": 15.25,
          "INR": 500.00
        },
        "weeklyChange": {
          "USD": 84.50,
          "CAD": 60.75,
          "INR": 2000.00
        }
      },
      "lastUpdated": "2024-01-15T10:30:00.000Z",
      "totalHoldings": 3
    },
    "timestamp": "2024-01-15T10:30:00.000Z",
    "stocksProcessed": 3
  }
}
```

## Supported Exchange Formats

| Suffix | Exchange | Example |
|--------|----------|---------|
| (none) | NYSE/NASDAQ | AAPL, MSFT |
| .TO | Toronto Stock Exchange | SHOP.TO, RY.TO |
| .NS | National Stock Exchange (India) | INFY.NS, TCS.NS |
| .BO | Bombay Stock Exchange | INFY.BO |
| .L | London Stock Exchange | BP.L |
| .AS | Australian Securities Exchange | BHP.AS |
| .PA | Euronext Paris | LVMH.PA |
| .F | Frankfurt Stock Exchange | SAP.F |

## Usage Examples

### Basic Usage

```javascript
const { handler } = require('./index');

const event = {
  stocks: [
    { symbol: 'AAPL', shares: 10 },
    { symbol: 'MSFT', shares: 5 }
  ],
  includePerformance: true
};

const result = await handler(event);
```

### API Gateway Integration

```javascript
const event = {
  body: JSON.stringify({
    stocks: [
      { symbol: 'AAPL', shares: 10 },
      { symbol: 'SHOP.TO', shares: 5 },
      { symbol: 'INFY.NS', shares: 100 }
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
    console.log('Portfolio data:', data.data);
  } else {
    console.error('Error:', JSON.parse(result.body));
  }
} catch (error) {
  console.error('Function execution failed:', error);
}
```

## Rate Limiting

The function implements intelligent rate limiting:

- **Concurrent Requests**: Maximum 5 concurrent API calls
- **Batch Delay**: 100ms delay between batches
- **Automatic Batching**: Automatically splits large requests into manageable batches

## Error Handling

The function handles various error scenarios:

- **Invalid Input**: Missing or malformed stock data
- **API Failures**: Yahoo Finance API errors or timeouts
- **Network Issues**: Connection problems or timeouts
- **Data Validation**: Missing required fields or invalid data types

### Common Error Responses

```json
{
  "statusCode": 400,
  "body": {
    "error": "Missing or invalid stocks array. Expected format: [{symbol: 'AAPL', shares: 10}]",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

```json
{
  "statusCode": 500,
  "body": {
    "error": "Failed to fetch portfolio data",
    "details": "Network timeout",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

## Testing

Run the test suite to verify functionality:

```bash
cd src/functions/data-fetcher
node test.js
```

The test suite covers:
- Basic functionality with various stock symbols
- Performance data inclusion/exclusion
- Error handling scenarios
- Input validation
- Direct invocation vs API Gateway events

## Dependencies

- **axios**: HTTP client for API requests
- **Node.js**: Runtime environment (v18+)

## Environment Variables

No environment variables are required. The function uses default AWS region configuration.

## Security Considerations

- **No API Keys**: Uses public Yahoo Finance endpoints
- **Rate Limiting**: Built-in protection against API abuse
- **Input Validation**: Comprehensive validation of all inputs
- **Error Sanitization**: Prevents sensitive information leakage

## Performance

- **Cold Start**: ~200-500ms (typical Lambda cold start)
- **Warm Execution**: ~50-200ms for typical requests
- **Memory Usage**: 128MB (configurable)
- **Timeout**: 30 seconds (configurable)

## Integration with Portfolio Analyzer

This function is designed to work seamlessly with the portfolio-analyzer function. The output format matches exactly what the analyzer expects:

- **holdings**: Array of stock objects with current prices and values
- **totalValue**: Aggregated values by currency
- **performance**: Daily and weekly changes by currency
- **lastUpdated**: Timestamp of data freshness

## Troubleshooting

### Common Issues

1. **Timeout Errors**: Increase Lambda timeout for large portfolios
2. **Memory Errors**: Increase memory allocation for complex requests
3. **API Failures**: Check Yahoo Finance service status
4. **Rate Limiting**: Reduce concurrent requests or increase delays

### Debug Mode

Enable detailed logging by setting the log level:

```javascript
console.log('Debug info:', {
  symbol: symbol,
  quoteData: quoteData,
  performanceData: performanceData
});
```

## Contributing

When contributing to this function:

1. Maintain the existing API contract
2. Add comprehensive error handling
3. Include tests for new functionality
4. Update documentation for any changes
5. Follow the existing code style and patterns
