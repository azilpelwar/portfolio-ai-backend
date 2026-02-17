/**
 * AI Transaction Extractor
 * 
 * Uses AWS Bedrock Claude to extract transaction data from bank emails
 */

const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');

class AIExtractor {
  constructor() {
    this.client = new BedrockRuntimeClient({ region: process.env.REGION || 'us-east-1' });
    this.modelId = 'anthropic.claude-3-haiku-20240307-v1:0'; // Faster, cheaper model
  }

  async extractTransaction(email) {
    const prompt = `You are a bank transaction email parser. Extract transaction details from the following bank email.

Email From: ${email.from}
Email Subject: ${email.subject}
Email Date: ${email.date}
Email Body:
${email.body}

Extract the following information and respond ONLY with valid JSON (no markdown, no explanation):
{
  "bankName": "Name of the bank",
  "accountLast4": "Last 4 digits of account number (or null)",
  "accountType": "checking, savings, or credit_card",
  "date": "Transaction date in YYYY-MM-DD format",
  "description": "Brief transaction description",
  "amount": "Transaction amount as positive number",
  "type": "credit or debit",
  "balance": "Account balance after transaction (or null)",
  "currency": "INR, USD, or CAD",
  "confidence": "Confidence score 0.0-1.0",
  "emailFrom": "${email.from}"
}

Rules:
- Amount should always be positive number
- Type should be "credit" for money received, "debit" for money spent
- Extract actual balance if mentioned (like "Available balance: Rs. 50,000")
- If you can't extract something reliably, use null
- Be conservative with confidence - only use >0.9 if you're very sure

Respond with ONLY the JSON object, nothing else.`;

    try {
      const payload = {
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: 500,
        temperature: 0.1, // Low temperature for consistent extraction
        messages: [{
          role: 'user',
          content: prompt
        }]
      };

      const command = new InvokeModelCommand({
        modelId: this.modelId,
        contentType: 'application/json',
        accept: 'application/json',
        body: JSON.stringify(payload)
      });

      const response = await this.client.send(command);
      const responseBody = JSON.parse(new TextDecoder().decode(response.body));
      const extractedText = responseBody.content[0].text;

      // Parse JSON from response
      const jsonMatch = extractedText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        console.error('❌ No JSON found in AI response:', extractedText);
        return null;
      }

      const extracted = JSON.parse(jsonMatch[0]);

      // Validate required fields
      if (!extracted.date || !extracted.amount || !extracted.type) {
        console.error('❌ Missing required fields in extraction:', extracted);
        return null;
      }

      console.log(`✅ AI extracted transaction: ${extracted.type} ${extracted.amount} on ${extracted.date} (confidence: ${extracted.confidence})`);

      return extracted;

    } catch (error) {
      console.error('❌ AI extraction error:', error);
      return null;
    }
  }
}

module.exports = AIExtractor;

