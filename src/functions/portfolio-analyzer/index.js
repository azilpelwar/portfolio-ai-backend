const { BedrockRuntimeClient, InvokeModelCommand } = require("@aws-sdk/client-bedrock-runtime");
const { validateToken } = require('../../utils/auth');

const client = new BedrockRuntimeClient({
    region: process.env.AWS_REGION || "us-east-1"
});

exports.handler = async (event) => {
    console.log('Received event:', JSON.stringify(event, null, 2));

    // Validate JWT token inline
    let user;
    try {
        const authHeader = event.headers?.Authorization || event.headers?.authorization;
        user = validateToken(authHeader);
    } catch (error) {
        console.error('Auth error:', error.message);
        return createResponse(error.statusCode || 401, {
            error: 'Unauthorized',
            message: error.message
        });
    }

    const userId = user.userId;
    const userEmail = user.email;
    const userName = user.name;

    console.log('Authenticated user:', { userId, userEmail, userName });
    
    try {
        // Handle different event sources (API Gateway, direct invoke, etc.)
        let body;
        if (event.body) {
            body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
        } else {
            body = event; // Direct invocation
        }
        
        const { userQuery, portfolioData } = body;
        
        if (!userQuery || !portfolioData) {
            return createResponse(400, {
                error: "Missing required fields: userQuery and portfolioData"
            });
        }
        
        // Create intelligent prompt for portfolio analysis with user context
        const prompt = createPortfolioPrompt(userQuery, portfolioData, { userId, userEmail, userName });
        console.log('Generated prompt length:', prompt.length);
        
        // Call Claude via Bedrock
        const aiResponse = await callClaude(prompt);
        
        // Log usage for cost tracking
        console.log('AI Response generated successfully');
        
        return createResponse(200, {
            response: aiResponse,
            timestamp: new Date().toISOString(),
            query: userQuery,
            portfolioSummary: getPortfolioSummary(portfolioData)
        });
        
    } catch (error) {
        console.error("Error in portfolio analyzer:", error);
        
        return createResponse(500, {
            error: "Failed to analyze portfolio",
            details: error.message,
            timestamp: new Date().toISOString()
        });
    }
};

async function callClaude(prompt) {
    const params = {
        modelId: "anthropic.claude-3-5-sonnet-20240620-v1:0",
        contentType: "application/json",
        accept: "application/json",
        body: JSON.stringify({
            anthropic_version: "bedrock-2023-05-31",
            max_tokens: 4000,
            temperature: 0.7,
            messages: [
                {
                    role: "user",
                    content: prompt
                }
            ]
        })
    };

    try {
        const command = new InvokeModelCommand(params);
        const response = await client.send(command);
        
        const responseBody = JSON.parse(new TextDecoder().decode(response.body));
        return responseBody.content[0].text;
        
    } catch (error) {
        console.error("Bedrock API Error:", error);
        throw new Error(`AI service unavailable: ${error.message}`);
    }
}

function createPortfolioPrompt(userQuery, portfolioData, userContext = {}) {
    const summary = getPortfolioSummary(portfolioData);
    const { userId, userEmail, userName } = userContext;
    
    // Build user greeting
    const userGreeting = userName || userEmail || 'valued client';
    
    return `You are an expert financial advisor with deep knowledge of multi-currency investing and portfolio analysis.

You are providing personalized advice to ${userGreeting}.
${userId ? `User ID: ${userId}` : ''}
${userEmail ? `User Email: ${userEmail}` : ''}

PORTFOLIO SUMMARY:
- Total Value: ${formatCurrencyValues(portfolioData.totalValue)}
- Number of Holdings: ${portfolioData.holdings?.length || 0}
- Currency Exposure: ${getCurrencyBreakdown(portfolioData)}
- Recent Performance: ${formatPerformance(portfolioData.performance)}

DETAILED HOLDINGS:
${formatHoldings(portfolioData.holdings)}

USER QUESTION: "${userQuery}"

Please provide a comprehensive response that:

1. **Directly answers** the user's specific question
2. **Uses actual data** from their portfolio for context
3. **Considers multi-currency implications** (USD, CAD, INR exchange rate impacts)
4. **Provides actionable insights** specific to their holdings
5. **Suggests next steps** if appropriate
6. **Maintains professional but friendly tone**

If the user asks for charts or visualizations:
- Describe the most appropriate chart type
- Provide the data structure needed
- Suggest specific insights the chart would reveal

Focus on practical, data-driven advice based on their actual portfolio composition.`;
}

function getPortfolioSummary(portfolioData) {
    const totalHoldings = portfolioData.holdings?.length || 0;
    const currencies = Object.keys(portfolioData.totalValue || {});
    const totalValue = Object.values(portfolioData.totalValue || {}).reduce((sum, val) => sum + val, 0);
    
    return {
        totalHoldings,
        currencies,
        approximateValue: totalValue,
        lastUpdated: portfolioData.lastUpdated
    };
}

function formatCurrencyValues(totalValue) {
    if (!totalValue) return "No data available";
    
    return Object.entries(totalValue)
        .map(([currency, value]) => `${currency}: ${formatCurrency(value, currency)}`)
        .join(", ");
}

function formatCurrency(value, currency) {
    const symbols = { USD: "$", CAD: "C$", INR: "₹" };
    const symbol = symbols[currency] || currency;
    return `${symbol}${value.toLocaleString()}`;
}

function getCurrencyBreakdown(portfolioData) {
    if (!portfolioData.holdings) return "No holdings data";
    
    const breakdown = {};
    portfolioData.holdings.forEach(holding => {
        const currency = holding.currency;
        breakdown[currency] = (breakdown[currency] || 0) + (holding.value || 0);
    });
    
    return Object.entries(breakdown)
        .map(([currency, value]) => `${currency}: ${formatCurrency(value, currency)}`)
        .join(", ");
}

function formatPerformance(performance) {
    if (!performance) return "No performance data available";
    
    const daily = performance.dailyChange || {};
    const weekly = performance.weeklyChange || {};
    
    const dailyStr = Object.entries(daily)
        .map(([currency, change]) => `${currency}: ${change > 0 ? '+' : ''}${formatCurrency(change, currency)}`)
        .join(", ");
        
    return `Daily: ${dailyStr}`;
}

function formatHoldings(holdings) {
    if (!holdings || holdings.length === 0) return "No holdings available";
    
    return holdings.map(holding => 
        `• ${holding.symbol}: ${holding.shares} shares @ ${formatCurrency(holding.currentPrice, holding.currency)} = ${formatCurrency(holding.value, holding.currency)}`
    ).join("\n");
}

function createResponse(statusCode, body) {
    return {
        statusCode,
        headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token",
            "Access-Control-Allow-Methods": "OPTIONS,POST,GET"
        },
        body: JSON.stringify(body)
    };
}