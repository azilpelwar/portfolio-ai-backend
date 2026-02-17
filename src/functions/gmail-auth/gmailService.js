/**
 * Gmail Service
 * 
 * Handles Gmail API interactions including authentication and email fetching
 */

const { google } = require('googleapis');
const db = require('../../database/connection');

class GmailService {
  constructor() {
    this.oauth2Client = new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      process.env.GMAIL_REDIRECT_URI
    );
  }

  async getAuthenticatedClient(userId) {
    // Get tokens from database
    const connection = await db.queryOne(
      'SELECT access_token, refresh_token, token_expiry FROM gmail_connections WHERE user_id = $1 AND is_active = true',
      [userId]
    );

    if (!connection) {
      throw new Error('No active Gmail connection found');
    }

    // Check if token expired
    const now = new Date();
    const tokenExpiry = connection.token_expiry ? new Date(connection.token_expiry) : null;
    
    // If no expiry date or token is expired, refresh it
    if (!tokenExpiry || tokenExpiry <= now) {
      // Check if refresh token exists
      if (!connection.refresh_token) {
        // Mark connection as inactive and throw error
        await db.queryOne(
          'UPDATE gmail_connections SET is_active = false, sync_status = \'token_expired\' WHERE user_id = $1',
          [userId]
        );
        throw new Error('Gmail refresh token is missing. Please reconnect your Gmail account.');
      }

      // Refresh token
      try {
        this.oauth2Client.setCredentials({
          refresh_token: connection.refresh_token
        });

        const { credentials } = await this.oauth2Client.refreshAccessToken();
        
        // Update in database
        await db.queryOne(
          'UPDATE gmail_connections SET access_token = $1, token_expiry = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $3',
          [credentials.access_token, new Date(credentials.expiry_date), userId]
        );

        this.oauth2Client.setCredentials(credentials);
      } catch (error) {
        // Handle invalid_grant error (refresh token expired/revoked)
        if (error.message && (error.message.includes('invalid_grant') || error.code === 'invalid_grant')) {
          console.error(`❌ Invalid refresh token for user ${userId}. Marking connection as inactive.`);
          
          // Mark connection as inactive
          await db.queryOne(
            'UPDATE gmail_connections SET is_active = false, sync_status = \'token_expired\' WHERE user_id = $1',
            [userId]
          );
          
          throw new Error('Gmail access token expired and refresh failed. Please reconnect your Gmail account.');
        }
        // Re-throw other errors
        throw error;
      }
    } else {
      this.oauth2Client.setCredentials({
        access_token: connection.access_token,
        refresh_token: connection.refresh_token
      });
    }

    return google.gmail({ version: 'v1', auth: this.oauth2Client });
  }

  async fetchBankEmails(userId, daysBack = 30) {
    const gmail = await this.getAuthenticatedClient(userId);
    
    // Calculate date filter
    const dateFrom = new Date();
    dateFrom.setDate(dateFrom.getDate() - daysBack);
    const dateStr = dateFrom.toISOString().split('T')[0].replace(/-/g, '/');

    // Query for bank transaction emails
    const query = `after:${dateStr} (from:alerts@hdfcbank.net OR from:emailstatement@icicibank.com OR from:sbicard@sbicard.com OR from:alerts.axisd@axisbank.com OR subject:"transaction" OR subject:"alert" OR subject:"statement")`;

    console.log(`🔍 Fetching emails with query: ${query}`);

    const response = await gmail.users.messages.list({
      userId: 'me',
      q: query,
      maxResults: 100
    });

    if (!response.data.messages) {
      console.log('📭 No bank emails found');
      return [];
    }

    console.log(`📧 Found ${response.data.messages.length} potential bank emails`);

    // Fetch full email content
    const emails = await Promise.all(
      response.data.messages.map(async (message) => {
        const email = await gmail.users.messages.get({
          userId: 'me',
          id: message.id,
          format: 'full'
        });

        return this.parseEmailData(email.data);
      })
    );

    return emails;
  }

  parseEmailData(emailData) {
    const headers = emailData.payload.headers;
    const getHeader = (name) => headers.find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';

    // Get email body
    let body = '';
    if (emailData.payload.body.data) {
      body = Buffer.from(emailData.payload.body.data, 'base64').toString('utf-8');
    } else if (emailData.payload.parts) {
      const textPart = emailData.payload.parts.find(part => part.mimeType === 'text/plain');
      if (textPart && textPart.body.data) {
        body = Buffer.from(textPart.body.data, 'base64').toString('utf-8');
      }
    }

    return {
      id: emailData.id,
      from: getHeader('from'),
      subject: getHeader('subject'),
      date: getHeader('date'),
      body: body.substring(0, 2000) // Limit body length
    };
  }
}

module.exports = GmailService;

