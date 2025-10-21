const { handler } = require('./index');

// Test data with various stock symbols and currencies
const testStocks = [
    { symbol: 'AAPL', shares: 10 },      // US Stock (USD)
    { symbol: 'SHOP.TO', shares: 5 },    // Canadian Stock (CAD)
    { symbol: 'INFY.NS', shares: 100 },  // Indian Stock (INR)
    { symbol: 'TCS.NS', shares: 50 },    // Indian Stock (INR)
    { symbol: 'MSFT', shares: 8 },       // US Stock (USD)
    { symbol: 'RY.TO', shares: 15 }      // Canadian Stock (CAD)
];

// Test the handler function
async function testDataFetcher() {
    console.log('🧪 Testing Data Fetcher Lambda Function\n');
    
    try {
        // Test 1: Fetch data with performance metrics
        console.log('📊 Test 1: Fetching portfolio data with performance metrics...');
        const result1 = await handler({
            body: JSON.stringify({
                stocks: testStocks,
                includePerformance: true
            })
        });
        
        console.log('✅ Test 1 Result:', JSON.stringify(result1, null, 2));
        
        // Test 2: Fetch data without performance metrics
        console.log('\n📊 Test 2: Fetching portfolio data without performance metrics...');
        const result2 = await handler({
            body: JSON.stringify({
                stocks: testStocks.slice(0, 3), // Test with fewer stocks
                includePerformance: false
            })
        });
        
        console.log('✅ Test 2 Result:', JSON.stringify(result2, null, 2));
        
        // Test 3: Error handling - invalid input
        console.log('\n❌ Test 3: Testing error handling with invalid input...');
        const result3 = await handler({
            body: JSON.stringify({
                stocks: 'invalid input'
            })
        });
        
        console.log('✅ Test 3 Result:', JSON.stringify(result3, null, 2));
        
        // Test 4: Error handling - missing shares
        console.log('\n❌ Test 4: Testing error handling with missing shares...');
        const result4 = await handler({
            body: JSON.stringify({
                stocks: [
                    { symbol: 'AAPL' }, // Missing shares
                    { symbol: 'MSFT', shares: 5 }
                ]
            })
        });
        
        console.log('✅ Test 4 Result:', JSON.stringify(result4, null, 2));
        
        // Test 5: Direct invocation (no body)
        console.log('\n📊 Test 5: Direct invocation without body...');
        const result5 = await handler({
            stocks: testStocks.slice(0, 2),
            includePerformance: true
        });
        
        console.log('✅ Test 5 Result:', JSON.stringify(result5, null, 2));
        
        console.log('\n🎉 All tests completed successfully!');
        
    } catch (error) {
        console.error('❌ Test failed:', error);
    }
}

// Test individual functions
async function testIndividualFunctions() {
    console.log('\n🔧 Testing Individual Functions\n');
    
    try {
        const { fetchStockData, fetchQuoteData, fetchPerformanceData } = require('./index');
        
        // Test quote data fetching
        console.log('📈 Testing quote data fetching for AAPL...');
        const quoteData = await fetchQuoteData('AAPL');
        console.log('Quote data:', JSON.stringify(quoteData, null, 2));
        
        // Test performance data fetching
        console.log('\n📊 Testing performance data fetching for AAPL...');
        const performanceData = await fetchPerformanceData('AAPL');
        console.log('Performance data:', JSON.stringify(performanceData, null, 2));
        
        // Test stock data fetching
        console.log('\n💼 Testing complete stock data fetching for AAPL...');
        const stockData = await fetchStockData({ symbol: 'AAPL', shares: 10 }, true);
        console.log('Stock data:', JSON.stringify(stockData, null, 2));
        
    } catch (error) {
        console.error('❌ Individual function test failed:', error);
    }
}

// Run tests if this file is executed directly
if (require.main === module) {
    console.log('🚀 Starting Data Fetcher Tests...\n');
    
    // Run main tests
    testDataFetcher()
        .then(() => {
            // Run individual function tests
            return testIndividualFunctions();
        })
        .then(() => {
            console.log('\n✨ All tests completed!');
            process.exit(0);
        })
        .catch((error) => {
            console.error('\n💥 Test suite failed:', error);
            process.exit(1);
        });
}

module.exports = {
    testDataFetcher,
    testIndividualFunctions
};
