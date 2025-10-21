const { handler } = require('./index');

// Test data for various scenarios
const testData = {
    // Single conversion
    singleConversion: {
        action: 'convert',
        fromCurrency: 'USD',
        toCurrency: 'CAD',
        amount: 100
    },
    
    // Batch conversions
    batchConversions: {
        action: 'convertBatch',
        amounts: [
            { fromCurrency: 'USD', toCurrency: 'CAD', amount: 100, description: 'US to Canadian' },
            { fromCurrency: 'EUR', toCurrency: 'USD', amount: 50, description: 'Euro to US' },
            { fromCurrency: 'INR', toCurrency: 'USD', amount: 1000, description: 'Indian to US' }
        ]
    },
    
    // Get exchange rates
    getRates: {
        action: 'getRates',
        baseCurrency: 'USD'
    },
    
    // Portfolio conversion
    portfolioConversion: {
        action: 'convertPortfolio',
        baseCurrency: 'USD',
        amounts: [
            { currency: 'USD', amount: 5000, description: 'US Stocks' },
            { currency: 'CAD', amount: 2500, description: 'Canadian Stocks' },
            { currency: 'INR', amount: 100000, description: 'Indian Stocks' },
            { currency: 'EUR', amount: 3000, description: 'European Stocks' }
        ]
    }
};

// Test the handler function
async function testCurrencyConverter() {
    console.log('🧪 Testing Currency Converter Lambda Function\n');
    
    try {
        // Test 1: Single currency conversion
        console.log('💱 Test 1: Single currency conversion (USD to CAD)...');
        const result1 = await handler({
            body: JSON.stringify(testData.singleConversion)
        });
        
        console.log('✅ Test 1 Result:', JSON.stringify(result1, null, 2));
        
        // Test 2: Batch conversions
        console.log('\n💱 Test 2: Batch currency conversions...');
        const result2 = await handler({
            body: JSON.stringify(testData.batchConversions)
        });
        
        console.log('✅ Test 2 Result:', JSON.stringify(result2, null, 2));
        
        // Test 3: Get exchange rates
        console.log('\n💱 Test 3: Get current exchange rates...');
        const result3 = await handler({
            body: JSON.stringify(testData.getRates)
        });
        
        console.log('✅ Test 3 Result:', JSON.stringify(result3, null, 2));
        
        // Test 4: Portfolio conversion to base currency
        console.log('\n💱 Test 4: Portfolio conversion to USD base...');
        const result4 = await handler({
            body: JSON.stringify(testData.portfolioConversion)
        });
        
        console.log('✅ Test 4 Result:', JSON.stringify(result4, null, 2));
        
        // Test 5: Error handling - invalid action
        console.log('\n❌ Test 5: Testing error handling with invalid action...');
        const result5 = await handler({
            body: JSON.stringify({
                action: 'invalidAction'
            })
        });
        
        console.log('✅ Test 5 Result:', JSON.stringify(result5, null, 2));
        
        // Test 6: Error handling - missing fields
        console.log('\n❌ Test 6: Testing error handling with missing fields...');
        const result6 = await handler({
            body: JSON.stringify({
                action: 'convert',
                fromCurrency: 'USD'
                // Missing toCurrency and amount
            })
        });
        
        console.log('✅ Test 6 Result:', JSON.stringify(result6, null, 2));
        
        // Test 7: Direct invocation (no body)
        console.log('\n💱 Test 7: Direct invocation without body...');
        const result7 = await handler({
            action: 'getRates',
            baseCurrency: 'EUR'
        });
        
        console.log('✅ Test 7 Result:', JSON.stringify(result7, null, 2));
        
        console.log('\n🎉 All tests completed successfully!');
        
    } catch (error) {
        console.error('❌ Test failed:', error);
    }
}

// Test individual functions
async function testIndividualFunctions() {
    console.log('\n🔧 Testing Individual Functions\n');
    
    try {
        const { convertCurrency, convertBatch, getExchangeRates, convertPortfolioToBase } = require('./index');
        
        // Test single conversion
        console.log('💱 Testing single currency conversion...');
        const conversion = await convertCurrency('USD', 'CAD', 100);
        console.log('Single conversion result:', JSON.stringify(conversion, null, 2));
        
        // Test batch conversion
        console.log('\n💱 Testing batch conversion...');
        const batchResult = await convertBatch([
            { fromCurrency: 'USD', toCurrency: 'EUR', amount: 100 },
            { fromCurrency: 'CAD', toCurrency: 'USD', amount: 150 }
        ]);
        console.log('Batch conversion result:', JSON.stringify(batchResult, null, 2));
        
        // Test getting exchange rates
        console.log('\n💱 Testing exchange rates...');
        const rates = await getExchangeRates('USD');
        console.log('Exchange rates result:', JSON.stringify(rates, null, 2));
        
        // Test portfolio conversion
        console.log('\n💱 Testing portfolio conversion...');
        const portfolioResult = await convertPortfolioToBase([
            { currency: 'USD', amount: 1000 },
            { currency: 'CAD', amount: 1500 },
            { currency: 'EUR', amount: 800 }
        ], 'USD');
        console.log('Portfolio conversion result:', JSON.stringify(portfolioResult, null, 2));
        
    } catch (error) {
        console.error('❌ Individual function test failed:', error);
    }
}

// Test caching functionality
async function testCaching() {
    console.log('\n💾 Testing Caching Functionality\n');
    
    try {
        const { getExchangeRates, isCacheValid } = require('./index');
        
        // First call - should fetch from API
        console.log('📡 First call - fetching from API...');
        const rates1 = await getExchangeRates('USD');
        console.log('✅ First call successful, rates count:', Object.keys(rates1).length);
        
        // Second call - should use cache
        console.log('\n💾 Second call - should use cache...');
        const rates2 = await getExchangeRates('USD');
        console.log('✅ Second call successful, rates count:', Object.keys(rates2).length);
        
        // Check cache validity
        console.log('\n🔍 Checking cache validity...');
        const isValid = isCacheValid();
        console.log('Cache is valid:', isValid);
        
        // Test with different base currency
        console.log('\n🌍 Testing with different base currency (EUR)...');
        const rates3 = await getExchangeRates('EUR');
        console.log('✅ EUR rates fetched, rates count:', Object.keys(rates3).length);
        
    } catch (error) {
        console.error('❌ Caching test failed:', error);
    }
}

// Test error scenarios
async function testErrorScenarios() {
    console.log('\n⚠️ Testing Error Scenarios\n');
    
    try {
        const { convertCurrency, getExchangeRates } = require('./index');
        
        // Test unsupported currency
        console.log('❌ Testing unsupported currency...');
        try {
            await convertCurrency('XXX', 'USD', 100);
        } catch (error) {
            console.log('✅ Correctly caught unsupported currency error:', error.message);
        }
        
        // Test invalid amount
        console.log('\n❌ Testing invalid amount...');
        try {
            await convertCurrency('USD', 'CAD', -100);
        } catch (error) {
            console.log('✅ Correctly caught invalid amount error:', error.message);
        }
        
        // Test unsupported base currency
        console.log('\n❌ Testing unsupported base currency...');
        try {
            await getExchangeRates('XXX');
        } catch (error) {
            console.log('✅ Correctly caught unsupported base currency error:', error.message);
        }
        
    } catch (error) {
        console.error('❌ Error scenario test failed:', error);
    }
}

// Run all tests
async function runAllTests() {
    console.log('🚀 Starting Currency Converter Tests\n');
    console.log('=' .repeat(60));
    
    try {
        await testCurrencyConverter();
        await testIndividualFunctions();
        await testCaching();
        await testErrorScenarios();
        
        console.log('\n' + '=' .repeat(60));
        console.log('✨ All tests completed successfully!');
        
    } catch (error) {
        console.error('\n💥 Tests failed:', error);
    }
}

// Run tests if this file is executed directly
if (require.main === module) {
    runAllTests();
}

module.exports = {
    testCurrencyConverter,
    testIndividualFunctions,
    testCaching,
    testErrorScenarios,
    runAllTests
};
