/**
 * Analytics API Lambda Handler
 * Provides aggregated portfolio data for charts and visualizations
 */

const analyticsModel = require('../../database/models/analytics');

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Create a standardized API response
 * @param {number} statusCode - HTTP status code
 * @param {Object} body - Response body
 * @param {Object} headers - Additional headers
 * @returns {Object} - API Gateway response object
 */
function createResponse(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token',
      'Access-Control-Allow-Methods': 'GET,OPTIONS',
      ...headers
    },
    body: JSON.stringify(body, null, 2)
  };
}

/**
 * Extract user ID from Clerk authorizer context
 * @param {Object} event - API Gateway event
 * @returns {string} - User ID
 * @throws {Error} If user ID is not found in authorizer context
 */
function getUserId(event) {
  const clerkUserId = event.requestContext?.authorizer?.userId;
  
  if (!clerkUserId) {
    throw new Error('User authentication required. Please provide valid JWT token.');
  }
  
  console.log('Using Clerk user ID from authorizer:', clerkUserId);
  return clerkUserId;
}

// ============================================================================
// ACTION HANDLERS
// ============================================================================

/**
 * Get allocation breakdowns (currency, broker, account type, top holdings)
 */
async function getAllocationData(userId) {
  try {
    console.log(`Fetching allocation data for user: ${userId}`);
    
    // Execute all queries in parallel for better performance
    const [currencyAllocation, brokerAllocation, accountTypeAllocation, topHoldings] = await Promise.all([
      analyticsModel.getCurrencyAllocation(userId),
      analyticsModel.getBrokerAllocation(userId),
      analyticsModel.getAccountTypeAllocation(userId),
      analyticsModel.getTopHoldings(userId, 10)
    ]);
    
    // Transform results to match expected format
    const response = {
      byCurrency: currencyAllocation.map(row => ({
        currency: row.currency,
        value: parseFloat(row.value) || 0,
        holdingsCount: parseInt(row.holdings_count) || 0,
        percentage: parseFloat(row.percentage) || 0
      })),
      byBroker: brokerAllocation.map(row => ({
        broker: row.broker,
        value: parseFloat(row.value) || 0,
        holdingsCount: parseInt(row.holdings_count) || 0,
        percentage: parseFloat(row.percentage) || 0
      })),
      byAccountType: accountTypeAllocation.map(row => ({
        type: row.type,
        value: parseFloat(row.value) || 0,
        holdingsCount: parseInt(row.holdings_count) || 0,
        percentage: parseFloat(row.percentage) || 0
      })),
      topHoldings: topHoldings.map(row => ({
        symbol: row.symbol,
        companyName: row.company_name || null,
        value: parseFloat(row.value) || 0,
        percentage: parseFloat(row.percentage) || 0,
        pnl: parseFloat(row.pnl) || 0,
        pnlPercentage: parseFloat(row.pnl_percentage) || 0,
        currency: row.currency,
        shares: parseFloat(row.shares) || 0
      }))
    };
    
    // If no holdings found, return empty arrays with message
    if (response.byCurrency.length === 0) {
      return createResponse(200, {
        ...response,
        message: 'No holdings found'
      });
    }
    
    return createResponse(200, response);
    
  } catch (error) {
    console.error('Error fetching allocation data:', error);
    throw new Error(`Failed to fetch allocation data: ${error.message}`);
  }
}

/**
 * Get P&L metrics (winners, losers, summary)
 */
async function getPerformanceData(userId) {
  try {
    console.log(`Fetching performance data for user: ${userId}`);
    
    // Execute all queries in parallel
    const [summary, winners, losers, pnlByCurrency] = await Promise.all([
      analyticsModel.getPerformanceSummary(userId),
      analyticsModel.getTopWinners(userId, 5),
      analyticsModel.getTopLosers(userId, 5),
      analyticsModel.getPnlByCurrency(userId)
    ]);
    
    const response = {
      summary: {
        totalInvested: parseFloat(summary.total_invested) || 0,
        totalValue: parseFloat(summary.total_value) || 0,
        totalPnl: parseFloat(summary.total_pnl) || 0,
        returnPercentage: parseFloat(summary.return_percentage) || 0,
        totalDayChange: parseFloat(summary.total_day_change) || 0,
        dayChangePercentage: parseFloat(summary.day_change_percentage) || 0
      },
      winners: winners.map(row => ({
        symbol: row.symbol,
        companyName: row.company_name || null,
        pnl: parseFloat(row.pnl) || 0,
        pnlPercentage: parseFloat(row.pnl_percentage) || 0,
        currentValue: parseFloat(row.current_value) || 0,
        currency: row.currency
      })),
      losers: losers.map(row => ({
        symbol: row.symbol,
        companyName: row.company_name || null,
        pnl: parseFloat(row.pnl) || 0,
        pnlPercentage: parseFloat(row.pnl_percentage) || 0,
        currentValue: parseFloat(row.current_value) || 0,
        currency: row.currency
      })),
      byCurrency: pnlByCurrency.map(row => ({
        currency: row.currency,
        pnl: parseFloat(row.pnl) || 0,
        invested: parseFloat(row.invested) || 0,
        returnPercentage: parseFloat(row.return_percentage) || 0
      }))
    };
    
    // If no holdings found, return empty arrays with message
    if (!summary || summary.total_value === null || summary.total_value === undefined) {
      return createResponse(200, {
        ...response,
        message: 'No holdings found'
      });
    }
    
    return createResponse(200, response);
    
  } catch (error) {
    console.error('Error fetching performance data:', error);
    throw new Error(`Failed to fetch performance data: ${error.message}`);
  }
}

/**
 * Get overall portfolio statistics
 */
async function getSummaryData(userId) {
  try {
    console.log(`Fetching summary data for user: ${userId}`);
    
    // Execute all queries in parallel
    const [summary, currencies, brokers] = await Promise.all([
      analyticsModel.getOverallSummary(userId),
      analyticsModel.getCurrencies(userId),
      analyticsModel.getBrokers(userId)
    ]);
    
    const response = {
      totalValue: parseFloat(summary?.total_value) || 0,
      totalInvested: parseFloat(summary?.total_invested) || 0,
      totalPnl: parseFloat(summary?.total_pnl) || 0,
      returnPercentage: parseFloat(summary?.return_percentage) || 0,
      holdingsCount: parseInt(summary?.holdings_count) || 0,
      dayChange: parseFloat(summary?.day_change) || 0,
      dayChangePercentage: parseFloat(summary?.day_change_percentage) || 0,
      currencies: currencies || [],
      currenciesCount: currencies?.length || 0,
      brokers: brokers || [],
      brokersCount: brokers?.length || 0,
      lastUpdated: summary?.last_updated || null
    };
    
    // If no holdings found, return zeros with message
    if (!summary || summary.total_value === null || summary.total_value === undefined) {
      return createResponse(200, {
        ...response,
        message: 'No holdings found'
      });
    }
    
    return createResponse(200, response);
    
  } catch (error) {
    console.error('Error fetching summary data:', error);
    throw new Error(`Failed to fetch summary data: ${error.message}`);
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

exports.handler = async (event) => {
  console.log('Received event:', JSON.stringify(event, null, 2));
  
  try {
    // Handle CORS preflight requests
    if (event.httpMethod === 'OPTIONS') {
      return createResponse(200, { message: 'CORS preflight successful' });
    }
    
    // Extract user ID
    let userId;
    try {
      userId = getUserId(event);
    } catch (error) {
      return createResponse(401, {
        error: 'Unauthorized',
        message: error.message
      });
    }
    
    // Get action from query parameters
    const action = event.queryStringParameters?.action;
    
    console.log(`Analytics API - Action: ${action}, User: ${userId}`);
    
    if (!action) {
      return createResponse(400, { 
        error: 'Missing action parameter',
        message: 'Please specify an action: allocation, performance, or summary'
      });
    }
    
    switch (action) {
      case 'allocation':
        return await getAllocationData(userId);
        
      case 'performance':
        return await getPerformanceData(userId);
        
      case 'summary':
        return await getSummaryData(userId);
        
      default:
        return createResponse(400, { 
          error: 'Invalid action',
          message: 'Valid actions are: allocation, performance, or summary'
        });
    }
    
  } catch (error) {
    console.error('Analytics API Error:', error);
    
    // Determine appropriate HTTP status code
    let statusCode = 500;
    if (error.message.includes('not found') || error.message.includes('Not Found')) {
      statusCode = 404;
    } else if (error.message.includes('required') || error.message.includes('Invalid') || error.message.includes('Missing')) {
      statusCode = 400;
    } else if (error.message.includes('Unauthorized') || error.message.includes('authentication required')) {
      statusCode = 401;
    }
    
    return createResponse(statusCode, {
      error: 'Analytics API Error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
};

