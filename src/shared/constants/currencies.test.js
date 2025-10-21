/**
 * Test file for shared currency constants and utilities
 */

const {
    SUPPORTED_CURRENCIES,
    EXCHANGE_RATE_APIS,
    CACHE_CONFIG,
    RATE_LIMITING_CONFIG,
    VALIDATION_RULES,
    ROUNDING_RULES,
    isValidCurrency,
    getCurrencyMetadata,
    getSupportedCurrencyCodes,
    getMajorCurrencies,
    getBaseCurrencies,
    formatCurrency,
    applyRounding,
    validateAmount,
    getConfig
} = require('./currencies');

// Test data
const testCurrencies = ['USD', 'CAD', 'INR', 'EUR', 'GBP', 'JPY', 'AUD', 'CHF', 'CNY', 'SGD'];
const testAmounts = [0, 0.01, 100, 1000.50, 1000000, 999999999.99];

console.log('🧪 Testing Shared Currency Constants and Utilities\n');
console.log('=' .repeat(70));

// Test 1: Currency Metadata
console.log('📊 Test 1: Currency Metadata\n');
testCurrencies.forEach(code => {
    const metadata = getCurrencyMetadata(code);
    if (metadata) {
        console.log(`✅ ${code}: ${metadata.name} (${metadata.symbol}) - ${metadata.description}`);
        console.log(`   Region: ${metadata.region}, Precision: ${metadata.precision}, Major: ${metadata.isMajor}`);
    } else {
        console.log(`❌ ${code}: No metadata found`);
    }
});

// Test 2: Currency Validation
console.log('\n🔍 Test 2: Currency Validation\n');
const testValidationCodes = ['USD', 'CAD', 'INR', 'EUR', 'INVALID', '', null, undefined];
testValidationCodes.forEach(code => {
    const isValid = isValidCurrency(code);
    console.log(`Currency '${code}': ${isValid ? '✅ Valid' : '❌ Invalid'}`);
});

// Test 3: Supported Currency Lists
console.log('\n📋 Test 3: Supported Currency Lists\n');
console.log(`All supported currencies: ${getSupportedCurrencyCodes().join(', ')}`);
console.log(`Major currencies: ${getMajorCurrencies().join(', ')}`);
console.log(`Base currencies: ${getBaseCurrencies().join(', ')}`);

// Test 4: Currency Formatting
console.log('\n💱 Test 4: Currency Formatting\n');
const formatTestCases = [
    { amount: 1234.56, currency: 'USD' },
    { amount: 1000, currency: 'CAD' },
    { amount: 50000, currency: 'INR' },
    { amount: 999.99, currency: 'EUR' },
    { amount: 1000000, currency: 'JPY' }
];

formatTestCases.forEach(testCase => {
    try {
        const formatted = formatCurrency(testCase.amount, testCase.currency);
        const formattedWithCode = formatCurrency(testCase.amount, testCase.currency, { showCode: true });
        const compact = formatCurrency(testCase.amount, testCase.currency, { compact: true });
        
        console.log(`✅ ${testCase.amount} ${testCase.currency}:`);
        console.log(`   Standard: ${formatted}`);
        console.log(`   With Code: ${formattedWithCode}`);
        console.log(`   Compact: ${compact}`);
    } catch (error) {
        console.log(`❌ Error formatting ${testCase.amount} ${testCase.currency}: ${error.message}`);
    }
});

// Test 5: Rounding Rules
console.log('\n🔢 Test 5: Rounding Rules\n');
const roundingTestCases = [
    { amount: 123.456, currency: 'USD', expected: 123.46 },
    { amount: 123.456, currency: 'JPY', expected: 123 },
    { amount: 999.999, currency: 'CAD', expected: 1000.00 },
    { amount: 0.001, currency: 'INR', expected: 0.00 }
];

roundingTestCases.forEach(testCase => {
    try {
        const rounded = applyRounding(testCase.amount, testCase.currency);
        const isCorrect = Math.abs(rounded - testCase.expected) < 0.01;
        console.log(`${testCase.amount} ${testCase.currency} → ${rounded} ${isCorrect ? '✅' : '❌'} (expected: ${testCase.expected})`);
    } catch (error) {
        console.log(`❌ Error rounding ${testCase.amount} ${testCase.currency}: ${error.message}`);
    }
});

// Test 6: Amount Validation
console.log('\n✅ Test 6: Amount Validation\n');
testAmounts.forEach(amount => {
    const validation = validateAmount(amount, 'USD');
    console.log(`Amount ${amount}: ${validation.isValid ? '✅ Valid' : '❌ Invalid'}`);
    if (!validation.isValid) {
        validation.errors.forEach(error => console.log(`   Error: ${error}`));
    }
});

// Test 7: Configuration
console.log('\n⚙️ Test 7: Configuration\n');
const environments = ['development', 'staging', 'production'];
environments.forEach(env => {
    const config = getConfig(env);
    console.log(`${env.toUpperCase()} Environment:`);
    console.log(`   Cache TTL: ${config.cache.ttl / 1000 / 60} minutes`);
    console.log(`   Rate Limit Delay: ${config.rateLimiting.delayBetweenRequests}ms`);
    console.log(`   Max Retries: ${config.rateLimiting.maxRetries}`);
});

// Test 8: API Configuration
console.log('\n🌐 Test 8: API Configuration\n');
Object.entries(EXCHANGE_RATE_APIS).forEach(([key, api]) => {
    console.log(`${key.toUpperCase()} API:`);
    console.log(`   Name: ${api.name}`);
    console.log(`   Base URL: ${api.baseUrl}`);
    console.log(`   Requires API Key: ${api.requiresApiKey ? 'Yes' : 'No'}`);
    console.log(`   Rate Limit: ${api.rateLimit}ms between requests`);
    console.log(`   Max Requests/Min: ${api.maxRequestsPerMinute}`);
});

// Test 9: Validation Rules
console.log('\n📏 Test 9: Validation Rules\n');
console.log(`Amount Limits: ${VALIDATION_RULES.amounts.minAmount} to ${VALIDATION_RULES.amounts.maxAmount}`);
console.log(`Batch Size Limit: ${VALIDATION_RULES.batch.maxBatchSize}`);
console.log(`Strict Validation: ${VALIDATION_RULES.currencies.strictValidation}`);
console.log(`Allow Unknown Currencies: ${VALIDATION_RULES.currencies.allowUnknownCurrencies}`);

// Test 10: Rounding Rules
console.log('\n🎯 Test 10: Rounding Rules\n');
Object.entries(ROUNDING_RULES).forEach(([currency, rule]) => {
    console.log(`${currency}: ${rule.method} to ${rule.precision} decimal places`);
});

// Test 11: Edge Cases
console.log('\n🔍 Test 11: Edge Cases\n');

// Test invalid currency formatting
try {
    formatCurrency(100, 'INVALID');
    console.log('❌ Should have thrown error for invalid currency');
} catch (error) {
    console.log('✅ Correctly threw error for invalid currency:', error.message);
}

// Test invalid amount validation
const invalidAmounts = [-100, 0, 2000000000];
invalidAmounts.forEach(amount => {
    const validation = validateAmount(amount, 'USD');
    console.log(`Amount ${amount}: ${validation.isValid ? '✅ Valid' : '❌ Invalid'}`);
    if (!validation.isValid) {
        validation.errors.forEach(error => console.log(`   Error: ${error}`));
    }
});

// Test currency metadata edge cases
const edgeCaseCodes = ['', null, undefined, 'usd', 'Usd', 'USD'];
edgeCaseCodes.forEach(code => {
    const metadata = getCurrencyMetadata(code);
    if (code === 'USD' || code === 'usd' || code === 'Usd') {
        console.log(`✅ ${code}: ${metadata ? 'Metadata found' : 'No metadata'}`);
    } else {
        console.log(`❌ ${code}: ${metadata ? 'Unexpected metadata' : 'Correctly no metadata'}`);
    }
});

console.log('\n' + '=' .repeat(70));
console.log('✨ All currency constant tests completed!');

// Export test functions for external use
module.exports = {
    testCurrencies,
    testAmounts,
    formatTestCases,
    roundingTestCases
};
