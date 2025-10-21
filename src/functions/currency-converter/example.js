const { handler } = require('./index');

// Example 1: Simple Currency Conversion
async function exampleSimpleConversion() {
    console.log('💱 Example 1: Simple Currency Conversion\n');
    
    const conversionRequest = {
        action: 'convert',
        fromCurrency: 'USD',
        toCurrency: 'CAD',
        amount: 100
    };
    
    try {
        const result = await handler(conversionRequest);
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Conversion successful!');
            console.log(`$${data.data.originalAmount} USD = ${data.data.convertedAmount} CAD`);
            console.log(`Exchange Rate: 1 USD = ${data.data.exchangeRate} CAD`);
            console.log(`Timestamp: ${data.data.timestamp}`);
            console.log(`Cache Info: ${data.cacheInfo.isCached ? 'Using cached rates' : 'Fresh rates from API'}`);
        } else {
            console.error('❌ Conversion failed:', JSON.parse(result.body));
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

// Example 2: Batch Currency Conversions
async function exampleBatchConversions() {
    console.log('\n💱 Example 2: Batch Currency Conversions\n');
    
    const batchRequest = {
        action: 'convertBatch',
        amounts: [
            { fromCurrency: 'USD', toCurrency: 'EUR', amount: 1000, description: 'US to Euro' },
            { fromCurrency: 'CAD', toCurrency: 'USD', amount: 1500, description: 'Canadian to US' },
            { fromCurrency: 'INR', toCurrency: 'USD', amount: 50000, description: 'Indian to US' },
            { fromCurrency: 'GBP', toCurrency: 'CAD', amount: 500, description: 'British to Canadian' }
        ]
    };
    
    try {
        const result = await handler(batchRequest);
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Batch conversion completed!');
            console.log(`Successful: ${data.data.successful}, Failed: ${data.data.failed}, Total: ${data.data.total}`);
            
            data.data.conversions.forEach(conversion => {
                if (conversion.error) {
                    console.log(`❌ ${conversion.description}: ${conversion.error}`);
                } else {
                    console.log(`✅ ${conversion.description}: ${conversion.originalAmount} ${conversion.fromCurrency} = ${conversion.convertedAmount} ${conversion.toCurrency}`);
                }
            });
        } else {
            console.error('❌ Batch conversion failed:', JSON.parse(result.body));
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

// Example 3: Portfolio Currency Conversion
async function examplePortfolioConversion() {
    console.log('\n💱 Example 3: Portfolio Currency Conversion\n');
    
    const portfolioRequest = {
        action: 'convertPortfolio',
        baseCurrency: 'USD',
        amounts: [
            { currency: 'USD', amount: 25000, description: 'US Stocks Portfolio' },
            { currency: 'CAD', amount: 15000, description: 'Canadian Stocks Portfolio' },
            { currency: 'INR', amount: 2000000, description: 'Indian Stocks Portfolio' },
            { currency: 'EUR', amount: 12000, description: 'European Stocks Portfolio' },
            { currency: 'GBP', amount: 8000, description: 'UK Stocks Portfolio' }
        ]
    };
    
    try {
        const result = await handler(portfolioRequest);
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Portfolio conversion completed!');
            console.log(`Base Currency: ${data.data.baseCurrency}`);
            console.log(`Total Portfolio Value: $${data.data.totalInBase.toLocaleString()} USD`);
            console.log(`Successful Conversions: ${data.data.successful}, Failed: ${data.data.failed}`);
            
            console.log('\n📊 Portfolio Breakdown:');
            data.data.convertedAmounts.forEach(item => {
                if (item.error) {
                    console.log(`❌ ${item.description}: ${item.error}`);
                } else {
                    const percentage = ((item.convertedAmount / data.data.totalInBase) * 100).toFixed(2);
                    console.log(`✅ ${item.description}: $${item.convertedAmount.toLocaleString()} USD (${percentage}%)`);
                    if (item.originalCurrency !== item.baseCurrency) {
                        console.log(`   Original: ${item.originalAmount.toLocaleString()} ${item.originalCurrency}`);
                        console.log(`   Exchange Rate: 1 ${item.originalCurrency} = ${item.exchangeRate} ${item.baseCurrency}`);
                    }
                }
            });
        } else {
            console.error('❌ Portfolio conversion failed:', JSON.parse(result.body));
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

// Example 4: Get Current Exchange Rates
async function exampleGetRates() {
    console.log('\n💱 Example 4: Get Current Exchange Rates\n');
    
    const ratesRequest = {
        action: 'getRates',
        baseCurrency: 'USD'
    };
    
    try {
        const result = await handler(ratesRequest);
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Exchange rates retrieved successfully!');
            console.log(`Base Currency: ${ratesRequest.baseCurrency}`);
            console.log(`Timestamp: ${data.timestamp}`);
            console.log(`Cache Status: ${data.cacheInfo.isCached ? 'Using cached rates' : 'Fresh rates from API'}`);
            
            console.log('\n📈 Current Exchange Rates:');
            Object.entries(data.data).forEach(([currency, rate]) => {
                if (currency !== ratesRequest.baseCurrency) {
                    console.log(`   1 ${ratesRequest.baseCurrency} = ${rate} ${currency}`);
                }
            });
            
            // Show rates in reverse (other currencies to USD)
            console.log('\n📉 Reverse Exchange Rates:');
            Object.entries(data.data).forEach(([currency, rate]) => {
                if (currency !== ratesRequest.baseCurrency) {
                    const reverseRate = (1 / rate).toFixed(4);
                    console.log(`   1 ${currency} = ${reverseRate} ${ratesRequest.baseCurrency}`);
                }
            });
        } else {
            console.error('❌ Failed to get exchange rates:', JSON.parse(result.body));
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

// Example 5: Multi-Currency Shopping Cart
async function exampleShoppingCart() {
    console.log('\n💱 Example 5: Multi-Currency Shopping Cart\n');
    
    const cartItems = [
        { name: 'Laptop', price: 1200, currency: 'USD', description: 'US Store' },
        { name: 'Headphones', price: 150, currency: 'CAD', description: 'Canadian Store' },
        { name: 'Phone Case', price: 2000, currency: 'INR', description: 'Indian Store' },
        { name: 'Keyboard', price: 80, currency: 'EUR', description: 'European Store' }
    ];
    
    try {
        // Convert all items to USD for comparison
        const conversionRequest = {
            action: 'convertPortfolio',
            baseCurrency: 'USD',
            amounts: cartItems.map(item => ({
                currency: item.currency,
                amount: item.price,
                description: item.name
            }))
        };
        
        const result = await handler(conversionRequest);
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Shopping cart conversion completed!');
            console.log(`Total Cart Value: $${data.data.totalInBase.toFixed(2)} USD`);
            
            console.log('\n🛒 Shopping Cart Items:');
            cartItems.forEach((item, index) => {
                const conversion = data.data.convertedAmounts[index];
                if (conversion && !conversion.error) {
                    console.log(`✅ ${item.name}: $${conversion.convertedAmount.toFixed(2)} USD`);
                    console.log(`   Original: ${item.price} ${item.currency} (${item.description})`);
                    if (item.currency !== 'USD') {
                        console.log(`   Exchange Rate: 1 ${item.currency} = ${conversion.exchangeRate} USD`);
                    }
                } else {
                    console.log(`❌ ${item.name}: Conversion failed - ${conversion?.error || 'Unknown error'}`);
                }
            });
            
            // Show savings if buying in different currencies
            console.log('\n💰 Currency Comparison Tips:');
            const usdItems = cartItems.filter(item => item.currency === 'USD');
            const foreignItems = cartItems.filter(item => item.currency !== 'USD');
            
            if (usdItems.length > 0 && foreignItems.length > 0) {
                const usdTotal = usdItems.reduce((sum, item) => sum + item.price, 0);
                const foreignTotal = data.data.totalInBase - usdTotal;
                console.log(`   US Items Total: $${usdTotal.toFixed(2)} USD`);
                console.log(`   Foreign Items Total: $${foreignTotal.toFixed(2)} USD`);
                console.log(`   Consider exchange rates and fees when shopping internationally!`);
            }
        } else {
            console.error('❌ Shopping cart conversion failed:', JSON.parse(result.body));
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

// Example 6: Investment Portfolio Analysis
async function exampleInvestmentAnalysis() {
    console.log('\n💱 Example 6: Investment Portfolio Analysis\n');
    
    const investments = [
        { name: 'US Tech Stocks', amount: 50000, currency: 'USD', category: 'Growth' },
        { name: 'Canadian Real Estate', amount: 75000, currency: 'CAD', category: 'Real Estate' },
        { name: 'Indian IT Companies', amount: 5000000, currency: 'INR', category: 'Technology' },
        { name: 'European Bonds', amount: 25000, currency: 'EUR', category: 'Fixed Income' },
        { name: 'UK Dividend Stocks', amount: 30000, currency: 'GBP', category: 'Income' }
    ];
    
    try {
        // Convert to USD for analysis
        const conversionRequest = {
            action: 'convertPortfolio',
            baseCurrency: 'USD',
            amounts: investments.map(inv => ({
                currency: inv.currency,
                amount: inv.amount,
                description: inv.name
            }))
        };
        
        const result = await handler(conversionRequest);
        
        if (result.statusCode === 200) {
            const data = JSON.parse(result.body);
            console.log('✅ Investment portfolio analysis completed!');
            console.log(`Total Portfolio Value: $${data.data.totalInBase.toLocaleString()} USD`);
            
            // Group by category
            const categoryAnalysis = {};
            investments.forEach((inv, index) => {
                const conversion = data.data.convertedAmounts[index];
                if (conversion && !conversion.error) {
                    if (!categoryAnalysis[inv.category]) {
                        categoryAnalysis[inv.category] = { total: 0, investments: [] };
                    }
                    categoryAnalysis[inv.category].total += conversion.convertedAmount;
                    categoryAnalysis[inv.category].investments.push({
                        name: inv.name,
                        amount: conversion.convertedAmount,
                        originalCurrency: inv.currency,
                        originalAmount: inv.amount
                    });
                }
            });
            
            console.log('\n📊 Portfolio Allocation by Category:');
            Object.entries(categoryAnalysis).forEach(([category, data]) => {
                const percentage = ((data.total / result.data.totalInBase) * 100).toFixed(2);
                console.log(`\n${category} (${percentage}%): $${data.total.toLocaleString()} USD`);
                data.investments.forEach(inv => {
                    console.log(`  • ${inv.name}: $${inv.amount.toLocaleString()} USD (${inv.originalAmount.toLocaleString()} ${inv.originalCurrency})`);
                });
            });
            
            // Currency exposure analysis
            console.log('\n🌍 Currency Exposure Analysis:');
            const currencyExposure = {};
            investments.forEach((inv, index) => {
                const conversion = data.data.convertedAmounts[index];
                if (conversion && !conversion.error) {
                    if (!currencyExposure[inv.currency]) {
                        currencyExposure[inv.currency] = 0;
                    }
                    currencyExposure[inv.currency] += conversion.convertedAmount;
                }
            });
            
            Object.entries(currencyExposure).forEach(([currency, amount]) => {
                const percentage = ((amount / result.data.totalInBase) * 100).toFixed(2);
                console.log(`  ${currency}: ${percentage}% ($${amount.toLocaleString()} USD)`);
            });
            
        } else {
            console.error('❌ Investment analysis failed:', JSON.parse(result.body));
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

// Run all examples
async function runAllExamples() {
    console.log('🚀 Running Currency Converter Examples\n');
    console.log('=' .repeat(70));
    
    try {
        await exampleSimpleConversion();
        await exampleBatchConversions();
        await examplePortfolioConversion();
        await exampleGetRates();
        await exampleShoppingCart();
        await exampleInvestmentAnalysis();
        
        console.log('\n' + '=' .repeat(70));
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
    exampleSimpleConversion,
    exampleBatchConversions,
    examplePortfolioConversion,
    exampleGetRates,
    exampleShoppingCart,
    exampleInvestmentAnalysis,
    runAllExamples
};
