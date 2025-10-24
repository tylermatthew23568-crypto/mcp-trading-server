# MCP Trading Server HTTP API Integration Guide

This comprehensive guide provides everything web developers need to integrate their applications with the MCP Trading Server's HTTP API.

## Table of Contents

1. [Setup and Configuration](#1-setup-and-configuration)
2. [Authentication Flow](#2-authentication-flow)
3. [API Integration Guide](#3-api-integration-guide)
4. [Code Examples](#4-code-examples)
5. [Best Practices](#5-best-practices)
6. [Troubleshooting](#6-troubleshooting)

## 1. Setup and Configuration

### Environment Variables

The MCP Trading Server requires the following environment variables to be configured:

```bash
# Required OAuth 2.0 credentials
AIRTRADE_CLIENT_ID=your_client_id_here
AIRTRADE_CLIENT_SECRET=your_client_secret_here
AIRTRADE_ACCESS_TOKEN=your_access_token_here

# Optional server configuration
HTTP_PORT=3479  # Port for HTTP API server (default: 3479)
MODE=http       # Server mode: 'http', 'mcp', or 'both' (default: both)
```

### Starting the Server

To start the server in HTTP API mode:

```bash
# Build the server first
npm run build

# Start in HTTP mode only
npm run start:http

# Or start with both MCP and HTTP modes
npm start
```

The server will start on the configured port (default: 3479) and provide REST API endpoints.

### Prerequisites

- Node.js v16 or higher
- npm
- Valid AirTrade Capital API credentials

## 2. Authentication Flow

### OAuth 2.0 Authorization Code Flow

The MCP Trading Server uses OAuth 2.0 for authentication. Here's how to obtain and manage access tokens:

#### 1. Generate Authorization URL

```javascript
const generateAuthUrl = () => {
  const clientId = process.env.AIRTRADE_CLIENT_ID;
  const state = crypto.randomBytes(16).toString('hex');
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope: 'read:portfolio read:quotes trade:execute',
    state: state,
    redirect_uri: 'https://your-app.com/oauth/callback'
  });
  return `https://finance.webdevineer.com/oauth/authorize?${params.toString()}`;
};
```

#### 2. Exchange Code for Tokens

```javascript
const exchangeCodeForTokens = async (code) => {
  try {
    const response = await axios.post('https://finance.webdevineer.com/oauth/token', {
      grant_type: 'authorization_code',
      code: code,
      client_id: process.env.AIRTRADE_CLIENT_ID,
      client_secret: process.env.AIRTRADE_CLIENT_SECRET,
      redirect_uri: 'https://your-app.com/oauth/callback'
    }, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    });

    const { access_token, refresh_token, expires_in } = response.data;
    const expires_at = new Date(Date.now() + expires_in * 1000);

    return {
      access_token,
      refresh_token,
      expires_at
    };
  } catch (error) {
    throw new Error(`Failed to exchange code for tokens: ${error.message}`);
  }
};
```

#### 3. Token Storage and Management

```javascript
class TokenManager {
  constructor() {
    this.tokens = new Map();
  }

  storeTokens(userId, tokenData) {
    this.tokens.set(userId, {
      ...tokenData,
      expires_at: new Date(tokenData.expires_at)
    });
  }

  getTokens(userId) {
    const tokenData = this.tokens.get(userId);
    if (!tokenData) return null;

    // Check if token is expired
    if (new Date() >= tokenData.expires_at) {
      this.tokens.delete(userId);
      return null;
    }

    return tokenData;
  }

  async refreshToken(userId) {
    const tokenData = this.tokens.get(userId);
    if (!tokenData || !tokenData.refresh_token) {
      throw new Error('No refresh token available');
    }

    try {
      const response = await axios.post('https://finance.webdevineer.com/oauth/token', {
        grant_type: 'refresh_token',
        refresh_token: tokenData.refresh_token,
        client_id: process.env.AIRTRADE_CLIENT_ID,
        client_secret: process.env.AIRTRADE_CLIENT_SECRET
      });

      const newTokenData = {
        access_token: response.data.access_token,
        refresh_token: response.data.refresh_token || tokenData.refresh_token,
        expires_at: new Date(Date.now() + response.data.expires_in * 1000)
      };

      this.storeTokens(userId, newTokenData);
      return newTokenData;
    } catch (error) {
      this.tokens.delete(userId);
      throw new Error(`Token refresh failed: ${error.message}`);
    }
  }
}
```

## 3. API Integration Guide

### Base URL and Authentication

**Base URL:** `http://localhost:3479` (or your configured host/port)

**Authentication:** All endpoints require Bearer token authentication:

```http
Authorization: Bearer <your_access_token>
```

### API Endpoints

#### GET /portfolio/summary

Get a summary of the trading portfolio.

**Parameters:**

- `account_id` (optional): Account ID to get summary for

**Response:** Portfolio summary data

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
     "http://localhost:3000/portfolio/summary?account_id=12345"
```

#### GET /quotes/:symbol

Get real-time quote for a stock symbol.

**Parameters:**

- `symbol` (required): Stock symbol (e.g., AAPL, GOOGL)

**Response:** Real-time quote data

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
     "http://localhost:3000/quotes/AAPL"
```

#### POST /orders

Execute a trade order.

**Request Body:**

```json
{
  "symbol": "AAPL",
  "side": "buy",
  "quantity": 10,
  "order_type": "market",
  "price": 150.00  // Required for limit orders
}
```

**Response:** Order execution result

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"symbol":"AAPL","side":"buy","quantity":10,"order_type":"market"}' \
     "http://localhost:3000/orders"
```

#### GET /risk/tolerance

Check risk tolerance for an account.

**Parameters:**

- `account_id` (optional): Account ID to check risk for

**Response:** Risk tolerance data

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
     "http://localhost:3000/risk/tolerance?account_id=12345"
```

#### GET /portfolio/balance

Get portfolio balance.

**Parameters:**

- `account_id` (optional): Account ID to get balance for

**Response:** Portfolio balance data

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
     "http://localhost:3000/portfolio/balance?account_id=12345"
```

### Error Handling

All endpoints return standardized error responses:

```json
{
  "error": "Error message description"
}
```

**HTTP Status Codes:**

- `200`: Success
- `400`: Bad Request (validation errors)
- `401`: Unauthorized (invalid/missing token)
- `500`: Internal Server Error

### Rate Limiting

The API implements rate limiting to prevent abuse. If you exceed the rate limit, you'll receive a `429 Too Many Requests` response.

**Rate Limits:**

- 100 requests per minute per user
- 1000 requests per hour per user

## 4. Code Examples

### JavaScript/TypeScript Client Library

```javascript
class TradingAPIClient {
  constructor(baseURL = 'http://localhost:3000') {
    this.baseURL = baseURL;
    this.tokenManager = new TokenManager();
  }

  async request(endpoint, options = {}) {
    const url = `${this.baseURL}${endpoint}`;
    const config = {
      headers: {
        'Authorization': `Bearer ${this.tokenManager.getTokens(userId)?.access_token}`,
        'Content-Type': 'application/json',
        ...options.headers
      },
      ...options
    };

    try {
      const response = await axios(url, config);
      return response.data;
    } catch (error) {
      if (error.response?.status === 401) {
        // Token might be expired, try to refresh
        await this.tokenManager.refreshToken(userId);
        // Retry the request
        config.headers.Authorization = `Bearer ${this.tokenManager.getTokens(userId)?.access_token}`;
        const retryResponse = await axios(url, config);
        return retryResponse.data;
      }
      throw error;
    }
  }

  async getPortfolioSummary(userId, accountId = null) {
    const params = accountId ? `?account_id=${accountId}` : '';
    return this.request(`/portfolio/summary${params}`);
  }

  async getRealtimeQuote(userId, symbol) {
    return this.request(`/quotes/${symbol}`);
  }

  async executeOrder(userId, orderData) {
    return this.request('/orders', {
      method: 'POST',
      data: orderData
    });
  }

  async getRiskTolerance(userId, accountId = null) {
    const params = accountId ? `?account_id=${accountId}` : '';
    return this.request(`/risk/tolerance${params}`);
  }

  async getPortfolioBalance(userId, accountId = null) {
    const params = accountId ? `?account_id=${accountId}` : '';
    return this.request(`/portfolio/balance${params}`);
  }
}
```

### React Hook Example

```javascript
import { useState, useEffect } from 'react';
import { TradingAPIClient } from './trading-api-client';

const useTradingAPI = (userId) => {
  const [client] = useState(() => new TradingAPIClient());
  const [portfolio, setPortfolio] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchPortfolio = async (accountId = null) => {
    setLoading(true);
    setError(null);
    try {
      const data = await client.getPortfolioSummary(userId, accountId);
      setPortfolio(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const executeOrder = async (orderData) => {
    setLoading(true);
    setError(null);
    try {
      const result = await client.executeOrder(userId, orderData);
      // Refresh portfolio after order execution
      await fetchPortfolio();
      return result;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return {
    portfolio,
    loading,
    error,
    fetchPortfolio,
    executeOrder
  };
};
```

### Authentication Helper Functions

```javascript
// utils/auth.js
export const generateAuthUrl = (redirectUri) => {
  const clientId = process.env.REACT_APP_AIRTRADE_CLIENT_ID;
  const state = crypto.randomBytes(16).toString('hex');
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope: 'read:portfolio read:quotes trade:execute',
    state: state,
    redirect_uri: redirectUri
  });
  return `https://finance.webdevineer.com/oauth/authorize?${params.toString()}`;
};

export const handleAuthCallback = async (code, redirectUri) => {
  try {
    const response = await axios.post('https://finance.webdevineer.com/oauth/token', {
      grant_type: 'authorization_code',
      code: code,
      client_id: process.env.REACT_APP_AIRTRADE_CLIENT_ID,
      client_secret: process.env.REACT_APP_AIRTRADE_CLIENT_SECRET,
      redirect_uri: redirectUri
    }, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    });

    const tokenData = {
      access_token: response.data.access_token,
      refresh_token: response.data.refresh_token,
      expires_at: new Date(Date.now() + response.data.expires_in * 1000)
    };

    // Store tokens (localStorage, secure cookie, etc.)
    localStorage.setItem('trading_tokens', JSON.stringify(tokenData));

    return tokenData;
  } catch (error) {
    throw new Error(`Authentication failed: ${error.message}`);
  }
};

export const getStoredTokens = () => {
  const stored = localStorage.getItem('trading_tokens');
  if (!stored) return null;

  const tokens = JSON.parse(stored);
  tokens.expires_at = new Date(tokens.expires_at);

  // Check if expired
  if (new Date() >= tokens.expires_at) {
    localStorage.removeItem('trading_tokens');
    return null;
  }

  return tokens;
};

export const refreshTokens = async () => {
  const tokens = getStoredTokens();
  if (!tokens?.refresh_token) {
    throw new Error('No refresh token available');
  }

  try {
    const response = await axios.post('https://finance.webdevineer.com/oauth/token', {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: process.env.REACT_APP_AIRTRADE_CLIENT_ID,
      client_secret: process.env.REACT_APP_AIRTRADE_CLIENT_SECRET
    });

    const newTokens = {
      access_token: response.data.access_token,
      refresh_token: response.data.refresh_token || tokens.refresh_token,
      expires_at: new Date(Date.now() + response.data.expires_in * 1000)
    };

    localStorage.setItem('trading_tokens', JSON.stringify(newTokens));
    return newTokens;
  } catch (error) {
    localStorage.removeItem('trading_tokens');
    throw new Error(`Token refresh failed: ${error.message}`);
  }
};
```

### Error Handling Utilities

```javascript
// utils/errorHandling.js
export class APIError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = 'APIError';
    this.status = status;
    this.data = data;
  }
}

export const handleAPIError = (error) => {
  if (error.response) {
    // Server responded with error status
    const { status, data } = error.response;
    switch (status) {
      case 400:
        throw new APIError('Invalid request data', status, data);
      case 401:
        throw new APIError('Authentication required', status, data);
      case 403:
        throw new APIError('Access forbidden', status, data);
      case 404:
        throw new APIError('Resource not found', status, data);
      case 429:
        throw new APIError('Rate limit exceeded', status, data);
      case 500:
        throw new APIError('Internal server error', status, data);
      default:
        throw new APIError(data?.error || 'Unknown error', status, data);
    }
  } else if (error.request) {
    // Network error
    throw new APIError('Network error - please check your connection', 0);
  } else {
    // Other error
    throw new APIError(error.message || 'Unknown error occurred', 0);
  }
};

export const withErrorHandling = (apiCall) => {
  return async (...args) => {
    try {
      return await apiCall(...args);
    } catch (error) {
      handleAPIError(error);
    }
  };
};
```

## 5. Best Practices

### Token Management

1. **Secure Storage**: Store tokens securely (HttpOnly cookies for web apps, secure storage for mobile)
2. **Automatic Refresh**: Implement automatic token refresh before expiration
3. **Token Rotation**: Use refresh tokens to obtain new access tokens
4. **Logout Handling**: Clear tokens on logout and redirect to login

### Request/Response Handling

1. **Retry Logic**: Implement exponential backoff for failed requests
2. **Caching**: Cache frequently accessed data (quotes, portfolio summary)
3. **Optimistic Updates**: Update UI immediately, then sync with server
4. **Loading States**: Show loading indicators during API calls

### Security Considerations

1. **HTTPS Only**: Always use HTTPS in production
2. **CORS Configuration**: Configure CORS properly for your domain
3. **Input Validation**: Validate all user inputs on both client and server
4. **Rate Limiting**: Respect API rate limits and implement client-side throttling

### Performance Optimization

1. **Connection Pooling**: Reuse HTTP connections
2. **Compression**: Enable gzip compression
3. **Pagination**: Use pagination for large datasets
4. **WebSockets**: Consider WebSockets for real-time data

## 6. Troubleshooting

### Common Integration Issues

#### Authentication Problems

**Issue:** "401 Unauthorized" errors
**Solutions:**

- Verify token is valid and not expired
- Check token format (should be "Bearer `<token>`")
- Ensure token was obtained from correct OAuth flow
- Check client credentials are correct

**Issue:** Token refresh failing
**Solutions:**

- Verify refresh token is stored correctly
- Check refresh token hasn't expired
- Ensure client secret is correct
- Check network connectivity to auth endpoint

#### API Request Issues

**Issue:** "400 Bad Request" errors
**Solutions:**

- Validate request payload against API schema
- Check required fields are present
- Verify data types match expected format
- Check URL encoding for special characters

**Issue:** "429 Too Many Requests"
**Solutions:**

- Implement exponential backoff retry logic
- Reduce request frequency
- Cache responses where appropriate
- Check rate limit headers in responses

#### Network and Connectivity

**Issue:** Connection timeouts
**Solutions:**

- Increase timeout values for slow networks
- Check server is running and accessible
- Verify firewall/proxy settings
- Test with different network connections

**Issue:** CORS errors
**Solutions:**

- Ensure server has proper CORS configuration
- Check request origin matches allowed origins
- Verify preflight requests are handled
- Use proxy for development if needed

### Debugging Tips

1. **Enable Logging**: Add comprehensive logging to your API client
2. **Use Browser DevTools**: Inspect network requests and responses
3. **Test with curl**: Verify API endpoints work independently
4. **Check Server Logs**: Review server-side logs for errors
5. **Validate Environment**: Ensure all required environment variables are set

### Support Resources

- **API Documentation**: Refer to the MCP Trading Server README.md
- **OAuth 2.0 Spec**: RFC 6749 for authentication details
- **AirTrade Capital API**: Check their developer documentation
- **Community Forums**: Search for similar integration issues

### Getting Help

If you encounter issues not covered here:

1. Check the server logs for detailed error messages
2. Verify your environment configuration
3. Test with the provided curl examples
4. Review the source code for implementation details
5. Contact the development team with specific error details

---

This integration guide covers everything needed to successfully connect web applications to the MCP Trading Server's HTTP API. For the latest updates and additional examples, check the project repository.
