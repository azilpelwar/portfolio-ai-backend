const { handler } = require('./index');

// Example 1: Simple US Portfolio
async function exampleUSPortfolio() {
    console.log('🇺🇸 Example 1: US Portfolio\n');
    
    const usStocks = [
        { symbol: 'AAPL', shares: 25 },
        { symbol: 'MSFT', shares: 15 },
        { symbol: 'GOOGL', shares: 8 },
        { symbol: 'AMZN', shares: 12 },
        { symbol: 'TSLA', shares: 30 }
    ];
    
    try {
        const result = await handler({
            stocks: usStocks,
            includePerformance: true
        });
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ US Portfolio Data:');
            console.log(`Total Holdings: ${data.data.totalHoldings}`);
            console.log(`Total Value: ${JSON.stringify(data.data.totalValue, null, 2)}`);
            console.log(`Last Updated: ${data.data.lastUpdated}`);
            
            // Show individual holdings
            data.data.holdings.forEach(holding => {
                console.log(`\n📊 ${holding.symbol} (${holding.companyName})`);
                console.log(`   Shares: ${holding.shares}`);
                console.log(`   Current Price: ${holding.currency} ${holding.currentPrice}`);
                console.log(`   Total Value: ${holding.currency} ${holding.value.toFixed(2)}`);
                
                if (holding.performance) {
                    const daily = holding.performance.dailyChange;
                    const weekly = holding.performance.weeklyChange;
                    console.log(`   Daily Change: ${daily > 0 ? '+' : ''}${holding.currency} ${daily.toFixed(2)}`);
                    console.log(`   Weekly Change: ${weekly > 0 ? '+' : ''}${holding.currency} ${weekly.toFixed(2)}`);
                }
            });
        }
    } catch (error) {
        console.error('❌ Error:', error);
    }
}

// Example 2: Multi-Currency International Portfolio
async function exampleInternationalPortfolio() {
    console.log('\n🌍 Example 2: International Multi-Currency Portfolio\n');
    
    const internationalStocks = [
        { symbol: 'AAPL', shares: 20 },        // USD
        { symbol: 'SHOP.TO', shares: 10 },     // CAD
        { symbol: 'INFY.NS', shares: 200 },    // INR
        { symbol: 'TCS.NS', shares: 100 },     // INR
        { symbol: 'BP.L', shares: 50 },        // GBP
        { symbol: 'LVMH.PA', shares: 5 }       // EUR
    ];
    
    try {
        const result = await handler({
            stocks: internationalStocks,
            includePerformance: true
        });
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ International Portfolio Data:');
            console.log(`Total Holdings: ${data.data.totalHoldings}`);
            console.log(`Currencies: ${Object.keys(data.data.totalValue).join(', ')}`);
            
            // Show breakdown by currency
            Object.entries(data.data.totalValue).forEach(([currency, value]) => {
                console.log(`\n💰 ${currency} Total: ${formatCurrency(value, currency)}`);
                
                // Show holdings in this currency
                const currencyHoldings = data.data.holdings.filter(h => h.currency === currency);
                currencyHoldings.forEach(holding => {
                    console.log(`   ${holding.symbol}: ${holding.shares} shares @ ${formatCurrency(holding.currentPrice, currency)}`);
                });
            });
            
            // Show performance summary
            if (data.data.performance) {
                console.log('\n📈 Performance Summary:');
                Object.entries(data.data.performance.dailyChange).forEach(([currency, change]) => {
                    const weeklyChange = data.data.performance.weeklyChange[currency] || 0;
                    console.log(`   ${currency}: Daily ${change > 0 ? '+' : ''}${formatCurrency(change, currency)}, Weekly ${weeklyChange > 0 ? '+' : ''}${formatCurrency(weeklyChange, currency)}`);
                });
            }
        }
    } catch (error) {
        console.error('❌ Error:', error);
    }
}

// Example 3: Performance Analysis Only
async function examplePerformanceAnalysis() {
    console.log('\n📊 Example 3: Performance Analysis Only\n');
    
    const techStocks = [
        { symbol: 'NVDA', shares: 5 },
        { symbol: 'AMD', shares: 20 },
        { symbol: 'INTC', shares: 25 }
    ];
    
    try {
        const result = await handler({
            stocks: techStocks,
            includePerformance: true
        });
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Tech Portfolio Performance Analysis:');
            
            // Calculate portfolio performance metrics
            let totalDailyChange = 0;
            let totalWeeklyChange = 0;
            let totalValue = 0;
            
            data.data.holdings.forEach(holding => {
                totalValue += holding.value;
                if (holding.performance) {
                    totalDailyChange += holding.performance.dailyChange;
                    totalWeeklyChange += holding.performance.weeklyChange;
                }
            });
            
            console.log(`\n📈 Portfolio Summary:`);
            console.log(`Total Value: ${formatCurrency(totalValue, 'USD')}`);
            console.log(`Daily Change: ${totalDailyChange > 0 ? '+' : ''}${formatCurrency(totalDailyChange, 'USD')} (${((totalDailyChange / totalValue) * 100).toFixed(2)}%)`);
            console.log(`Weekly Change: ${totalWeeklyChange > 0 ? '+' : ''}${formatCurrency(totalWeeklyChange, 'USD')} (${((totalWeeklyChange / totalValue) * 100).toFixed(2)}%)`);
            
            // Show best and worst performers
            const sortedHoldings = data.data.holdings.sort((a, b) => {
                if (!a.performance || !b.performance) return 0;
                return b.performance.dailyChangePercent - a.performance.dailyChangePercent;
            });
            
            console.log(`\n🏆 Best Daily Performer: ${sortedHoldings[0].symbol} (${sortedHoldings[0].performance?.dailyChangePercent.toFixed(2)}%)`);
            console.log(`📉 Worst Daily Performer: ${sortedHoldings[sortedHoldings.length - 1].symbol} (${sortedHoldings[sortedHoldings.length - 1].performance?.dailyChangePercent.toFixed(2)}%)`);
        }
    } catch (error) {
        console.error('❌ Error:', error);
    }
}

// Example 4: Error Handling and Validation
async function exampleErrorHandling() {
    console.log('\n⚠️ Example 4: Error Handling and Validation\n');
    
    const invalidInputs = [
        // Missing shares
        { symbol: 'AAPL' },
        // Invalid shares
        { symbol: 'MSFT', shares: -5 },
        // Empty symbol
        { symbol: '', shares: 10 },
        // Valid stock
        { symbol: 'GOOGL', shares: 5 }
    ];
    
    try {
        const result = await handler({
            stocks: invalidInputs,
            includePerformance: true
        });
        
        console.log('Response Status:', result.statusCode);
        console.log('Response Body:', JSON.parse(result.body));
        
    } catch (error) {
        console.error('❌ Function execution failed:', error);
    }
}

// Utility function for currency formatting
function formatCurrency(value, currency) {
    const symbols = {
        USD: '$',
        CAD: 'C$',
        INR: '₹',
        EUR: '€',
        GBP: '£'
    };
    
    const symbol = symbols[currency] || currency;
    return `${symbol}${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Run all examples
async function runAllExamples() {
    console.log('🚀 Running Data Fetcher Examples\n');
    console.log('=' .repeat(60));
    
    try {
        await exampleUSPortfolio();
        await exampleInternationalPortfolio();
        await examplePerformanceAnalysis();
        await exampleErrorHandling();
        
        console.log('\n' + '=' .repeat(60));
        console.log('✨ All examples completed successfully!');
        
    } catch (error) {
        console.error('\n💥 Examples failed:', error);
    }
}

// Run examples if this file is executed directly
if (require.main === module) {
    runAllExamples();
}

module.exports = {
    exampleUSPortfolio,
    exampleInternationalPortfolio,
    examplePerformanceAnalysis,
    exampleErrorHandling,
    runAllExamples
};
