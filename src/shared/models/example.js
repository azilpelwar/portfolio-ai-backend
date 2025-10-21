/**
 * Portfolio Model Usage Examples
 * 
 * This file demonstrates practical usage of the portfolio model functions
 * for common portfolio management scenarios.
 */

const {
    generateHoldingKey,
    parseHoldingKey,
    validateHoldingData,
    createPortfolioSummary,
    groupHoldingsBySymbol,
    calculatePortfolioPerformance
} = require('./portfolio');

// Mock holdings data for demonstration
const sampleHoldings = [
    {
        userId: 'user123',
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
        userId: 'user123',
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
        userId: 'user123',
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
    }
];

console.log('🚀 Portfolio Model Usage Examples\n');
console.log('=' .repeat(60));

// Example 1: Holding Key Management
console.log('🔑 Example 1: Holding Key Management\n');

const symbol = 'TSLA';
const timestamp = '2025-01-20T15:45:00.000Z';

const holdingKey = generateHoldingKey(symbol, timestamp);
console.log(`Generated holding key: ${holdingKey}`);

const parsed = parseHoldingKey(holdingKey);
console.log(`Parsed components:`);
console.log(`  Symbol: ${parsed.symbol}`);
console.log(`  Timestamp: ${parsed.timestamp}`);
console.log(`  Date: ${parsed.date.toLocaleString()}`);

// Example 2: Data Validation
console.log('\n✅ Example 2: Data Validation\n');

const testHoldingData = {
    symbol: 'MSFT',
    shares: 75,
    purchasePrice: 300.00,
    currentPrice: 320.00,
    currency: 'USD',
    purchaseDate: '2025-01-18T11:00:00.000Z',
    broker: 'Fidelity'
};

const validation = validateHoldingData(testHoldingData);
if (validation.isValid) {
    console.log('✅ Holding data is valid');
} else {
    console.log('❌ Validation errors:');
    validation.errors.forEach(error => console.log(`  - ${error}`));
}

// Example 3: Portfolio Summary
console.log('\n📊 Example 3: Portfolio Summary\n');

const summary = createPortfolioSummary(sampleHoldings);

console.log(`Portfolio Overview:`);
console.log(`  Total Holdings: ${summary.totalHoldings}`);
console.log(`  Total Value: $${summary.totalValue.toLocaleString()}`);
console.log(`  Total Cost: $${summary.totalCost.toLocaleString()}`);
console.log(`  Overall G/L: $${summary.totalUnrealizedGainLoss.toLocaleString()} (${summary.overallGainLossPercentage.toFixed(2)}%)`);

console.log('\nCurrency Breakdown:');
Object.entries(summary.currencies).forEach(([currency, data]) => {
    console.log(`  ${currency}: $${data.totalValue.toLocaleString()} (${data.gainLossPercentage.toFixed(2)}%)`);
});

console.log('\nSymbol Breakdown:');
Object.entries(summary.symbols).forEach(([symbol, data]) => {
    console.log(`  ${symbol}: ${data.totalShares} shares, $${data.totalValue.toLocaleString()} (${data.gainLossPercentage.toFixed(2)}%)`);
});

// Example 4: Holdings Grouping
console.log('\n🔗 Example 4: Holdings Grouping by Symbol\n');

const grouped = groupHoldingsBySymbol(sampleHoldings);

grouped.forEach(group => {
    console.log(`${group.symbol} (${group.currency}):`);
    console.log(`  Total Shares: ${group.totalShares}`);
    console.log(`  Average Purchase Price: ${group.currency} ${group.averagePurchasePrice.toFixed(2)}`);
    console.log(`  Total Value: ${group.currency} ${group.totalValue.toLocaleString()}`);
    console.log(`  Unrealized G/L: ${group.currency} ${group.unrealizedGainLoss.toLocaleString()} (${group.gainLossPercentage.toFixed(2)}%)`);
    console.log(`  Purchase Dates: ${group.purchaseDates.length} transaction(s)`);
});

// Example 5: Performance Analysis
console.log('\n📈 Example 5: Portfolio Performance Analysis\n');

const performance = calculatePortfolioPerformance(sampleHoldings);

console.log(`Performance Metrics:`);
console.log(`  Total Return: $${performance.totalReturn.toLocaleString()}`);
console.log(`  Total Return %: ${performance.totalReturnPercentage.toFixed(2)}%`);

console.log('\nRisk Metrics:');
console.log(`  Total Holdings: ${performance.riskMetrics.totalHoldings}`);
console.log(`  Diversified Symbols: ${performance.riskMetrics.diversifiedSymbols}`);
console.log(`  Diversified Currencies: ${performance.riskMetrics.diversifiedCurrencies}`);

if (performance.bestPerformer) {
    console.log(`\nBest Performer: ${performance.bestPerformer.symbol} (${performance.bestPerformer.gainLossPercentage.toFixed(2)}%)`);
}

if (performance.worstPerformer) {
    console.log(`Worst Performer: ${performance.worstPerformer.symbol} (${performance.worstPerformer.gainLossPercentage.toFixed(2)}%)`);
}

console.log('\nCurrency Allocation:');
performance.currencyBreakdown.forEach(breakdown => {
    console.log(`  ${breakdown.currency}: ${breakdown.percentageOfPortfolio.toFixed(2)}% of portfolio`);
});

// Example 6: Real-world Scenario - Portfolio Rebalancing Analysis
console.log('\n⚖️ Example 6: Portfolio Rebalancing Analysis\n');

function analyzePortfolioRebalancing(holdings) {
    const summary = createPortfolioSummary(holdings);
    const performance = calculatePortfolioPerformance(holdings);
    
    console.log('Portfolio Rebalancing Analysis:');
    console.log('==============================');
    
    // Identify overweight positions (>20% of portfolio)
    const overweightPositions = [];
    Object.entries(summary.symbols).forEach(([symbol, data]) => {
        const portfolioPercentage = (data.totalValue / summary.totalValue) * 100;
        if (portfolioPercentage > 20) {
            overweightPositions.push({
                symbol,
                percentage: portfolioPercentage,
                currency: data.currency
            });
        }
    });
    
    if (overweightPositions.length > 0) {
        console.log('\n⚠️ Overweight Positions (>20%):');
        overweightPositions.forEach(pos => {
            console.log(`  ${pos.symbol}: ${pos.percentage.toFixed(2)}% (${pos.currency})`);
        });
    } else {
        console.log('\n✅ No overweight positions detected');
    }
    
    // Identify underperforming positions
    const underperformers = Object.entries(summary.symbols)
        .filter(([_, data]) => data.gainLossPercentage < 0)
        .sort((a, b) => a[1].gainLossPercentage - b[1].gainLossPercentage);
    
    if (underperformers.length > 0) {
        console.log('\n📉 Underperforming Positions:');
        underperformers.forEach(([symbol, data]) => {
            console.log(`  ${symbol}: ${data.gainLossPercentage.toFixed(2)}% (${data.currency})`);
        });
    } else {
        console.log('\n🎉 All positions are profitable!');
    }
    
    // Currency diversification analysis
    const currencyCount = Object.keys(summary.currencies).length;
    if (currencyCount < 2) {
        console.log('\n💱 Consider adding international exposure for better diversification');
    } else {
        console.log(`\n🌍 Good currency diversification with ${currencyCount} currencies`);
    }
    
    return {
        overweightPositions,
        underperformers: underperformers.map(([symbol, data]) => ({ symbol, ...data })),
        currencyCount
    };
}

const rebalancingAnalysis = analyzePortfolioRebalancing(sampleHoldings);

// Example 7: Tax Loss Harvesting Analysis
console.log('\n💰 Example 7: Tax Loss Harvesting Analysis\n');

function analyzeTaxLossHarvesting(holdings) {
    const summary = createPortfolioSummary(holdings);
    
    console.log('Tax Loss Harvesting Opportunities:');
    console.log('==================================');
    
    // Find positions with losses
    const lossPositions = Object.entries(summary.symbols)
        .filter(([_, data]) => data.unrealizedGainLoss < 0)
        .sort((a, b) => a[1].unrealizedGainLoss - b[1].unrealizedGainLoss);
    
    if (lossPositions.length > 0) {
        console.log('\n📉 Positions with Unrealized Losses:');
        lossPositions.forEach(([symbol, data]) => {
            console.log(`  ${symbol}: ${data.currency} ${data.unrealizedGainLoss.toLocaleString()} (${data.gainLossPercentage.toFixed(2)}%)`);
        });
        
        const totalLosses = lossPositions.reduce((sum, [_, data]) => sum + Math.abs(data.unrealizedGainLoss), 0);
        console.log(`\nTotal Potential Tax Loss: $${totalLosses.toLocaleString()}`);
        
        // Estimate tax savings (assuming 15% capital gains tax rate)
        const estimatedTaxSavings = totalLosses * 0.15;
        console.log(`Estimated Tax Savings (15% rate): $${estimatedTaxSavings.toLocaleString()}`);
    } else {
        console.log('\n🎉 No tax loss harvesting opportunities - all positions are profitable!');
    }
    
    return {
        lossPositions: lossPositions.map(([symbol, data]) => ({ symbol, ...data })),
        totalLosses: lossPositions.reduce((sum, [_, data]) => sum + Math.abs(data.unrealizedGainLoss), 0)
    };
}

const taxAnalysis = analyzeTaxLossHarvesting(sampleHoldings);

console.log('\n' + '=' .repeat(60));
console.log('✨ Portfolio model examples completed!');

// Export examples for external use
module.exports = {
    sampleHoldings,
    analyzePortfolioRebalancing,
    analyzeTaxLossHarvesting,
    rebalancingAnalysis,
    taxAnalysis
};
