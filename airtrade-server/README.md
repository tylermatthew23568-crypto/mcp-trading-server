# AirTrade MCP Server

An MCP (Model Context Protocol) server that provides trading tools for the AirTrade Capital API.

## Features

This server implements the following trading tools:

- `get_portfolio_summary` - Get a summary of the trading portfolio
- `get_realtime_quote` - Get real-time quote for a stock symbol
- `execute_trade_order` - Execute a trade order (buy/sell)
- `check_risk_tolerance` - Check risk tolerance for an account
- `get_portfolio_balance` - Get portfolio balance

## Setup

### Prerequisites

- Node.js (v16 or higher)
- npm

### Installation

1. Install dependencies:

```bash
npm install
```

1. Build the server:

```bash
npm run build
```

### OAuth 2.0 Configuration

This server uses OAuth 2.0 authentication with the AirTrade Capital API. You need to obtain the following credentials:

1. **Client ID**: Register your application with AirTrade Capital to get a client ID
2. **Client Secret**: Obtain the client secret from your application registration
3. **Access Token**: Use the OAuth 2.0 flow to obtain an access token

#### Environment Variables

Set the following environment variables:

```bash
AIRTRADE_CLIENT_ID=your_client_id_here
AIRTRADE_CLIENT_SECRET=your_client_secret_here
AIRTRADE_ACCESS_TOKEN=your_access_token_here
HTTP_PORT=3479  # Optional: Port for HTTP API server (default: 3479)
MODE=both       # Optional: Server mode - 'http', 'mcp', or 'both' (default: both)
```

#### Obtaining OAuth Credentials

1. Visit the AirTrade Capital developer portal
2. Register your application
3. Note down your Client ID and Client Secret
4. Implement the OAuth 2.0 authorization flow to obtain an access token
5. Set the access token as an environment variable

### MCP Configuration

Add the server to your MCP settings file (typically `c:\Users\user\AppData\Roaming\Code\User\globalStorage\kilocode.kilo-code\settings\mcp_settings.json`):

```json
{
  "mcpServers": {
    "airtrade": {
      "command": "node",
      "args": ["/path/to/airtrade-server/build/index.js"],
      "env": {
        "AIRTRADE_CLIENT_ID": "your_client_id",
        "AIRTRADE_CLIENT_SECRET": "your_client_secret",
        "AIRTRADE_ACCESS_TOKEN": "your_access_token"
      }
    }
  }
}
```

## Usage

### MCP Mode

Once configured, the MCP server will expose the trading tools to your MCP-compatible client. You can then use commands like:

- Get portfolio summary: `get_portfolio_summary`
- Get real-time quote: `get_realtime_quote --symbol AAPL`
- Execute trade: `execute_trade_order --symbol AAPL --side buy --quantity 10 --order_type market`

### HTTP API Mode

The server also provides a REST API for web application integration. Start the server in HTTP mode:

```bash
npm run start:http
```

#### Authentication

All HTTP API endpoints require Bearer token authentication. Include the token in the Authorization header:

```bash
Authorization: Bearer <your_access_token>
```

#### API Endpoints

- **GET /portfolio/summary** - Get portfolio summary
  - Query params: `account_id` (optional)
  - Example: `GET http://localhost:3479/portfolio/summary`

- **GET /quotes/:symbol** - Get real-time quote
  - Path params: `symbol` (required)
  - Example: `GET http://localhost:3479/quotes/AAPL`

- **POST /orders** - Execute trade order
  - Body: `{ "symbol": "AAPL", "side": "buy", "quantity": 10, "order_type": "market", "price": 150.00 }`
  - Example: `POST http://localhost:3479/orders`

- **GET /risk/tolerance** - Check risk tolerance
  - Query params: `account_id` (optional)
  - Example: `GET http://localhost:3479/risk/tolerance`

- **GET /portfolio/balance** - Get portfolio balance
  - Query params: `account_id` (optional)
  - Example: `GET http://localhost:3479/portfolio/balance`

#### Running Both Modes

To run both MCP and HTTP servers simultaneously (default behavior):

```bash
npm start
```

Or set the MODE environment variable explicitly:

```bash
MODE=both npm start
```

## AirTrade Capital API Endpoints

The server communicates with the following AirTrade Capital API endpoints:

- `GET /portfolio/summary` - Portfolio summary
- `GET /quotes/realtime` - Real-time quotes
- `POST /orders` - Execute trade orders
- `GET /risk/tolerance` - Risk tolerance information
- `GET /portfolio/balance` - Portfolio balance

## Development

To modify the server:

1. Edit `src/index.ts`
2. Build: `npm run build`
3. Test your changes

## License

ISC
