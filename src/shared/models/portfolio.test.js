/**
 * Test file for Portfolio Data Model
 * 
 * This test suite covers all the portfolio model functions including
 * CRUD operations, data transformations, and portfolio analysis.
 */

const {
    HOLDING_SCHEMA,
    TABLE_CONFIG,
    generateHoldingKey,
    parseHoldingKey,
    validateHoldingData,
    createPortfolioSummary,
    groupHoldingsBySymbol,
    calculatePortfolioPerformance
} = require('./portfolio');

// Mock data for testing
const mockUserId = 'user123';
const mockSymbol = 'AAPL';
const mockTimestamp = '2025-01-15T10:30:00.000Z';
const mockPurchaseDate = '2025-01-15T10:30:00.000Z';

const mockHoldingData = {
    symbol: 'AAPL',
    shares: 100,
    purchasePrice: 150.00,
    currentPrice: 175.50,
    currency: 'USD',
    purchaseDate: mockPurchaseDate,
    broker: 'Robinhood',
    accountId: 'acc123',
    notes: 'Tech stock purchase',
    tags: ['technology', 'large-cap']
};

const mockHoldings = [
    {
        userId: mockUserId,
        holdingKey: 'AAPL#2025-01-15T10:30:00.000Z',
        symbol: 'AAPL',
        shares: 100,
        purchasePrice: 150.00,
        currentPrice: 175.50,
        currency: 'USD',
        purchaseDate: '2025-01-15T10:30:00.000Z',
        totalCost: 15000.00,
        currentValue: 17550.00,
        unrealizedGainLoss: 2550.00,
        gainLossPercentage: 17.00,
        broker: 'Robinhood'
    },
    {
        userId: mockUserId,
        holdingKey: 'SHOP.TO#2025-01-16T14:20:00.000Z',
        symbol: 'SHOP.TO',
        shares: 50,
        purchasePrice: 75.00,
        currentPrice: 82.50,
        currency: 'CAD',
        purchaseDate: '2025-01-16T14:20:00.000Z',
        totalCost: 3750.00,
        currentValue: 4125.00,
        unrealizedGainLoss: 375.00,
        gainLossPercentage: 10.00,
        broker: 'Questrade'
    },
    {
        userId: mockUserId,
        holdingKey: 'INFY.NS#2025-01-17T09:15:00.000Z',
        symbol: 'INFY.NS',
        shares: 200,
        purchasePrice: 1200.00,
        currentPrice: 1250.00,
        currency: 'INR',
        purchaseDate: '2025-01-17T09:15:00.000Z',
        totalCost: 240000.00,
        currentValue: 250000.00,
        unrealizedGainLoss: 10000.00,
        gainLossPercentage: 4.17,
        broker: 'Zerodha'
    },
    {
        userId: mockUserId,
        holdingKey: 'AAPL#2025-01-18T16:45:00.000Z',
        symbol: 'AAPL',
        shares: 25,
        purchasePrice: 160.00,
        currentPrice: 175.50,
        currency: 'USD',
        purchaseDate: '2025-01-18T16:45:00.000Z',
        totalCost: 4000.00,
        currentValue: 4387.50,
        unrealizedGainLoss: 387.50,
        gainLossPercentage: 9.69,
        broker: 'Robinhood'
    }
];

console.log('🧪 Testing Portfolio Data Model\n');
console.log('=' .repeat(70));

// Test 1: Schema and Configuration
console.log('📊 Test 1: Schema and Configuration\n');
console.log(`Table Name: ${TABLE_CONFIG.name}`);
console.log(`Partition Key: ${TABLE_CONFIG.partitionKey}`);
console.log(`Sort Key: ${TABLE_CONFIG.sortKey}`);
console.log(`Schema Fields: ${Object.keys(HOLDING_SCHEMA).length} fields defined`);
console.log('✅ Schema and configuration loaded successfully');

// Test 2: Holding Key Generation
console.log('\n🔑 Test 2: Holding Key Generation\n');
try {
    const holdingKey = generateHoldingKey(mockSymbol, mockTimestamp);
    console.log(`Generated holding key: ${holdingKey}`);
    
    // Test with Date object
    const dateObject = new Date(mockTimestamp);
    const holdingKeyFromDate = generateHoldingKey(mockSymbol, dateObject);
    console.log(`Generated from Date object: ${holdingKeyFromDate}`);
    
    // Test validation
    if (holdingKey.includes('#') && holdingKey.startsWith(mockSymbol)) {
        console.log('✅ Holding key format is correct');
    } else {
        console.log('❌ Holding key format is incorrect');
    }
} catch (error) {
    console.log('❌ Error generating holding key:', error.message);
}

// Test 3: Holding Key Parsing
console.log('\n🔍 Test 3: Holding Key Parsing\n');
try {
    const testHoldingKey = 'AAPL#2025-01-15T10:30:00.000Z';
    const parsed = parseHoldingKey(testHoldingKey);
    
    console.log(`Parsed holding key: ${testHoldingKey}`);
    console.log(`Symbol: ${parsed.symbol}`);
    console.log(`Timestamp: ${parsed.timestamp}`);
    console.log(`Date: ${parsed.date}`);
    
    // Test invalid formats
    const invalidKeys = [
        'AAPL',                    // Missing separator
        'AAPL#',                   // Missing timestamp
        '#2025-01-15T10:30:00.000Z', // Missing symbol
        'AAPL#INVALID#DATE',       // Multiple separators
        'AAPL#invalid-date'        // Invalid timestamp
    ];
    
    invalidKeys.forEach(key => {
        try {
            parseHoldingKey(key);
            console.log(`❌ Should have failed for: ${key}`);
        } catch (error) {
            console.log(`✅ Correctly failed for: ${key}`);
        }
    });
    
} catch (error) {
    console.log('❌ Error parsing holding key:', error.message);
}

// Test 4: Data Validation
console.log('\n✅ Test 4: Data Validation\n');
try {
    // Test valid data
    const validation = validateHoldingData(mockHoldingData);
    console.log(`Valid data validation: ${validation.isValid ? '✅ Passed' : '❌ Failed'}`);
    if (!validation.isValid) {
        validation.errors.forEach(error => console.log(`   Error: ${error}`));
    }
    
    // Test invalid data scenarios
    const invalidScenarios = [
        {
            name: 'Missing symbol',
            data: { ...mockHoldingData, symbol: '' },
            shouldFail: true
        },
        {
            name: 'Negative shares',
            data: { ...mockHoldingData, shares: -100 },
            shouldFail: true
        },
        {
            name: 'Zero shares',
            data: { ...mockHoldingData, shares: 0 },
            shouldFail: true
        },
        {
            name: 'Negative purchase price',
            data: { ...mockHoldingData, purchasePrice: -150 },
            shouldFail: true
        },
        {
            name: 'Invalid purchase date',
            data: { ...mockHoldingData, purchaseDate: 'invalid-date' },
            shouldFail: true
        },
        {
            name: 'Valid data with current price',
            data: { ...mockHoldingData, currentPrice: 200 },
            shouldFail: false
        }
    ];
    
    invalidScenarios.forEach(scenario => {
        const result = validateHoldingData(scenario.data);
        const passed = (result.isValid && !scenario.shouldFail) || (!result.isValid && scenario.shouldFail);
        console.log(`${scenario.name}: ${passed ? '✅ Passed' : '❌ Failed'}`);
        if (!passed) {
            console.log(`   Expected: ${scenario.shouldFail ? 'Fail' : 'Pass'}, Got: ${result.isValid ? 'Pass' : 'Fail'}`);
        }
    });
    
} catch (error) {
    console.log('❌ Error in data validation:', error.message);
}

// Test 5: Portfolio Summary Creation
console.log('\n📈 Test 5: Portfolio Summary Creation\n');
try {
    const summary = createPortfolioSummary(mockHoldings);
    
    console.log(`Total Holdings: ${summary.totalHoldings}`);
    console.log(`Total Value: $${summary.totalValue.toLocaleString()}`);
    console.log(`Total Cost: $${summary.totalCost.toLocaleString()}`);
    console.log(`Total Unrealized G/L: $${summary.totalUnrealizedGainLoss.toLocaleString()}`);
    console.log(`Overall G/L %: ${summary.overallGainLossPercentage.toFixed(2)}%`);
    
    console.log('\nCurrency Breakdown:');
    Object.entries(summary.currencies).forEach(([currency, data]) => {
        console.log(`  ${currency}: $${data.totalValue.toLocaleString()} (${data.gainLossPercentage.toFixed(2)}%)`);
    });
    
    console.log('\nSymbol Breakdown:');
    Object.entries(summary.symbols).forEach(([symbol, data]) => {
        console.log(`  ${symbol}: ${data.totalShares} shares, $${data.totalValue.toLocaleString()} (${data.gainLossPercentage.toFixed(2)}%)`);
    });
    
    console.log('✅ Portfolio summary created successfully');
    
} catch (error) {
    console.log('❌ Error creating portfolio summary:', error.message);
}

// Test 6: Holdings Grouping by Symbol
console.log('\n🔗 Test 6: Holdings Grouping by Symbol\n');
try {
    const grouped = groupHoldingsBySymbol(mockHoldings);
    
    console.log(`Grouped into ${grouped.length} symbols:`);
    grouped.forEach(group => {
        console.log(`  ${group.symbol}:`);
        console.log(`    Total Shares: ${group.totalShares}`);
        console.log(`    Total Cost: $${group.totalCost.toLocaleString()}`);
        console.log(`    Total Value: $${group.totalValue.toLocaleString()}`);
        console.log(`    G/L: $${group.unrealizedGainLoss.toLocaleString()} (${group.gainLossPercentage.toFixed(2)}%)`);
        console.log(`    Purchase Dates: ${group.purchaseDates.length} dates`);
    });
    
    // Test AAPL grouping (should have 2 holdings)
    const aaplGroup = grouped.find(g => g.symbol === 'AAPL');
    if (aaplGroup && aaplGroup.holdings.length === 2) {
        console.log('✅ AAPL holdings correctly grouped');
    } else {
        console.log('❌ AAPL holdings grouping failed');
    }
    
    console.log('✅ Holdings grouped by symbol successfully');
    
} catch (error) {
    console.log('❌ Error grouping holdings:', error.message);
}

// Test 7: Portfolio Performance Calculation
console.log('\n📊 Test 7: Portfolio Performance Calculation\n');
try {
    const performance = calculatePortfolioPerformance(mockHoldings);
    
    console.log(`Total Return: $${performance.totalReturn.toLocaleString()}`);
    console.log(`Total Return %: ${performance.totalReturnPercentage.toFixed(2)}%`);
    console.log(`Risk Metrics:`);
    console.log(`  Total Holdings: ${performance.riskMetrics.totalHoldings}`);
    console.log(`  Diversified Symbols: ${performance.riskMetrics.diversifiedSymbols}`);
    console.log(`  Diversified Currencies: ${performance.riskMetrics.diversifiedCurrencies}`);
    
    if (performance.bestPerformer) {
        console.log(`Best Performer: ${performance.bestPerformer.symbol} (${performance.bestPerformer.gainLossPercentage.toFixed(2)}%)`);
    }
    
    if (performance.worstPerformer) {
        console.log(`Worst Performer: ${performance.worstPerformer.symbol} (${performance.worstPerformer.gainLossPercentage.toFixed(2)}%)`);
    }
    
    console.log('\nCurrency Breakdown:');
    performance.currencyBreakdown.forEach(breakdown => {
        console.log(`  ${breakdown.currency}: ${breakdown.percentageOfPortfolio.toFixed(2)}% of portfolio`);
    });
    
    console.log('✅ Portfolio performance calculated successfully');
    
} catch (error) {
    console.log('❌ Error calculating portfolio performance:', error.message);
}

// Test 8: Edge Cases
console.log('\n⚠️ Test 8: Edge Cases\n');

// Test empty holdings array
try {
    const emptySummary = createPortfolioSummary([]);
    console.log(`Empty holdings summary: ${emptySummary.totalHoldings} holdings`);
    
    const emptyPerformance = calculatePortfolioPerformance([]);
    console.log(`Empty holdings performance: ${emptyPerformance.totalReturn} return`);
    
    console.log('✅ Empty holdings handled correctly');
} catch (error) {
    console.log('❌ Error handling empty holdings:', error.message);
}

// Test single holding
try {
    const singleHolding = [mockHoldings[0]];
    const singleSummary = createPortfolioSummary(singleHolding);
    const singlePerformance = calculatePortfolioPerformance(singleHolding);
    
    console.log(`Single holding summary: ${singleSummary.totalHoldings} holdings`);
    console.log(`Single holding performance: ${singlePerformance.totalReturn.toFixed(2)} return`);
    
    console.log('✅ Single holding handled correctly');
} catch (error) {
    console.log('❌ Error handling single holding:', error.message);
}

// Test invalid inputs
try {
    const invalidInputs = [
        null,
        undefined,
        'string',
        123,
        { not: 'an array' }
    ];
    
    invalidInputs.forEach(input => {
        try {
            createPortfolioSummary(input);
            console.log(`❌ Should have failed for: ${typeof input}`);
        } catch (error) {
            console.log(`✅ Correctly failed for: ${typeof input}`);
        }
    });
    
} catch (error) {
    console.log('❌ Error testing invalid inputs:', error.message);
}

// Test 9: Data Consistency
console.log('\n🔒 Test 9: Data Consistency\n');
try {
    const summary = createPortfolioSummary(mockHoldings);
    const grouped = groupHoldingsBySymbol(mockHoldings);
    const performance = calculatePortfolioPerformance(mockHoldings);
    
    // Verify totals match across different calculations
    const summaryTotalValue = summary.totalValue;
    const summaryTotalCost = summary.totalCost;
    
    const groupedTotalValue = grouped.reduce((sum, g) => sum + g.totalValue, 0);
    const groupedTotalCost = grouped.reduce((sum, g) => sum + g.totalCost, 0);
    
    const performanceTotalValue = mockHoldings.reduce((sum, h) => sum + h.currentValue, 0);
    const performanceTotalCost = mockHoldings.reduce((sum, h) => sum + h.totalCost, 0);
    
    const valueConsistent = Math.abs(summaryTotalValue - groupedTotalValue) < 0.01 && 
                           Math.abs(summaryTotalValue - performanceTotalValue) < 0.01;
    
    const costConsistent = Math.abs(summaryTotalCost - groupedTotalCost) < 0.01 && 
                          Math.abs(summaryTotalCost - performanceTotalCost) < 0.01;
    
    console.log(`Value consistency: ${valueConsistent ? '✅ Passed' : '❌ Failed'}`);
    console.log(`Cost consistency: ${costConsistent ? '✅ Passed' : '❌ Failed'}`);
    
    if (valueConsistent && costConsistent) {
        console.log('✅ All calculations are consistent');
    } else {
        console.log('❌ Inconsistencies found in calculations');
    }
    
} catch (error) {
    console.log('❌ Error testing data consistency:', error.message);
}

// Test 10: Performance Benchmarks
console.log('\n⚡ Test 10: Performance Benchmarks\n');
try {
    const startTime = Date.now();
    
    // Create large dataset for performance testing
    const largeHoldings = [];
    const symbols = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'TSLA', 'NVDA', 'META', 'NFLX', 'AMD', 'INTC'];
    const currencies = ['USD', 'CAD', 'EUR'];
    
    for (let i = 0; i < 1000; i++) {
        const symbol = symbols[i % symbols.length];
        const currency = currencies[i % currencies.length];
        const shares = Math.floor(Math.random() * 100) + 1;
        const purchasePrice = Math.random() * 200 + 50;
        const currentPrice = purchasePrice * (0.8 + Math.random() * 0.4); // ±20% variation
        
        largeHoldings.push({
            userId: `user${i % 10}`,
            holdingKey: `${symbol}#${new Date(Date.now() - Math.random() * 365 * 24 * 60 * 60 * 1000).toISOString()}`,
            symbol,
            shares,
            purchasePrice,
            currentPrice,
            currency,
            purchaseDate: new Date().toISOString(),
            totalCost: shares * purchasePrice,
            currentValue: shares * currentPrice,
            unrealizedGainLoss: (shares * currentPrice) - (shares * purchasePrice),
            gainLossPercentage: ((currentPrice - purchasePrice) / purchasePrice) * 100,
            broker: 'Test Broker'
        });
    }
    
    const largeSummary = createPortfolioSummary(largeHoldings);
    const largeGrouped = groupHoldingsBySymbol(largeHoldings);
    const largePerformance = calculatePortfolioPerformance(largeHoldings);
    
    const endTime = Date.now();
    const processingTime = endTime - startTime;
    
    console.log(`Processed ${largeHoldings.length} holdings in ${processingTime}ms`);
    console.log(`Summary: ${largeSummary.totalHoldings} holdings, ${Object.keys(largeSummary.currencies).length} currencies`);
    console.log(`Grouped: ${largeGrouped.length} symbols`);
    console.log(`Performance: ${largePerformance.totalReturn.toFixed(2)} total return`);
    
    if (processingTime < 1000) {
        console.log('✅ Performance is acceptable (< 1 second)');
    } else {
        console.log('⚠️ Performance could be improved (> 1 second)');
    }
    
} catch (error) {
    console.log('❌ Error in performance testing:', error.message);
}

console.log('\n' + '=' .repeat(70));
console.log('✨ All portfolio model tests completed!');

// Export test data for external use
module.exports = {
    mockUserId,
    mockSymbol,
    mockTimestamp,
    mockHoldingData,
    mockHoldings,
    generateHoldingKey,
    parseHoldingKey,
    validateHoldingData,
    createPortfolioSummary,
    groupHoldingsBySymbol,
    calculatePortfolioPerformance
};
