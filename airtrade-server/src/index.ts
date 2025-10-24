#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import axios from 'axios';
import dotenv from 'dotenv';
import { randomBytes } from 'crypto';
import express from 'express';
import cors from 'cors';

// Load environment variables from .env file
dotenv.config();

// Environment variables for OAuth 2.0
const CLIENT_ID = process.env.AIRTRADE_CLIENT_ID;
const CLIENT_SECRET = process.env.AIRTRADE_CLIENT_SECRET;
const ACCESS_TOKEN = process.env.AIRTRADE_ACCESS_TOKEN;
const BASE_URL = 'https://finance.webdevineer.com';

if (!CLIENT_ID || !CLIENT_SECRET || !ACCESS_TOKEN) {
    throw new Error('AIRTRADE_CLIENT_ID, AIRTRADE_CLIENT_SECRET, and AIRTRADE_ACCESS_TOKEN environment variables are required');
}

// In-memory token storage
interface TokenData {
    access_token: string;
    refresh_token: string;
    expires_at: Date;
}

const tokenStorage = new Map<string, TokenData>();
const tokenToUserMap = new Map<string, string>();

function getUserToken(userId: string): TokenData | undefined {
    return tokenStorage.get(userId);
}

function setUserToken(userId: string, tokenData: TokenData): void {
    tokenStorage.set(userId, tokenData);
    tokenToUserMap.set(tokenData.access_token, userId);
}

function deleteUserToken(userId: string): boolean {
    const tokenData = tokenStorage.get(userId);
    if (tokenData) {
        tokenToUserMap.delete(tokenData.access_token);
    }
    return tokenStorage.delete(userId);
}

function getUserIdFromToken(token: string): string | undefined {
    return tokenToUserMap.get(token);
}
// OAuth helper functions
function generateAuthorizationUrl(): string {
    const state = randomBytes(16).toString('hex');
    const params = new URLSearchParams({
        client_id: CLIENT_ID!,
        response_type: 'code',
        scope: 'read:portfolio read:quotes trade:execute',
        state: state,
        redirect_uri: 'https://finance.webdevineer.com/oauth/callback' // Assuming a callback URI
    });
    return `https://finance.webdevineer.com/oauth/authorize?${params.toString()}`;
}

async function exchangeCodeForTokens(code: string): Promise<TokenData> {
    try {
        const response = await axios.post('https://finance.webdevineer.com/oauth/token', {
            grant_type: 'authorization_code',
            code: code,
            client_id: CLIENT_ID!,
            client_secret: CLIENT_SECRET!,
            redirect_uri: 'https://finance.webdevineer.com/oauth/callback'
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
        throw new Error(`Failed to exchange code for tokens: ${error}`);
    }
}

// Extracted tool functions for reuse
async function getPortfolioSummary(userId: string, accountId?: string) {
    const tokenData = getUserToken(userId);
    if (!tokenData) {
        throw new Error("Authentication required. Please authenticate first.");
    }
    const userApiClient = axios.create({
        baseURL: BASE_URL,
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });
    const params = accountId ? { account_id: accountId } : {};
    const response = await userApiClient.get('/portfolio/summary', { params });
    return response.data;
}

async function getRealtimeQuote(userId: string, symbol: string) {
    const tokenData = getUserToken(userId);
    if (!tokenData) {
        throw new Error("Authentication required. Please authenticate first.");
    }
    const userApiClient = axios.create({
        baseURL: BASE_URL,
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });
    const response = await userApiClient.get('/quotes/realtime', {
        params: { symbol }
    });
    return response.data;
}

async function executeTradeOrder(userId: string, symbol: string, side: string, quantity: number, orderType: string, price?: number) {
    const tokenData = getUserToken(userId);
    if (!tokenData) {
        throw new Error("Authentication required. Please authenticate first.");
    }
    const userApiClient = axios.create({
        baseURL: BASE_URL,
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });

    if (orderType === 'limit' && !price) {
        throw new Error("Price is required for limit orders");
    }

    const orderData = {
        symbol,
        side,
        quantity,
        order_type: orderType,
        ...(price && { price })
    };

    const response = await userApiClient.post('/orders', orderData);
    return response.data;
}

async function checkRiskTolerance(userId: string, accountId?: string) {
    const tokenData = getUserToken(userId);
    if (!tokenData) {
        throw new Error("Authentication required. Please authenticate first.");
    }
    const userApiClient = axios.create({
        baseURL: BASE_URL,
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });
    const params = accountId ? { account_id: accountId } : {};
    const response = await userApiClient.get('/risk/tolerance', { params });
    return response.data;
}

async function getPortfolioBalance(userId: string, accountId?: string) {
    const tokenData = getUserToken(userId);
    if (!tokenData) {
        throw new Error("Authentication required. Please authenticate first.");
    }
    const userApiClient = axios.create({
        baseURL: BASE_URL,
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });
    const params = accountId ? { account_id: accountId } : {};
    const response = await userApiClient.get('/portfolio/balance', { params });
    return response.data;
}

// Create Express app
const app = express();
const PORT = process.env.HTTP_PORT || 3479;

// Middleware
app.use(cors());
app.use(express.json());

// Authentication middleware
const authenticateToken = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }

    const userId = getUserIdFromToken(token);
    if (!userId) {
        return res.status(401).json({ error: 'Invalid token' });
    }

    (req as any).userId = userId;
    next();
};

// Input validation schemas
const portfolioSummarySchema = z.object({
    account_id: z.string().optional()
});

const quoteSchema = z.object({
    symbol: z.string().min(1, "Symbol is required")
});

const orderSchema = z.object({
    symbol: z.string().min(1, "Symbol is required"),
    side: z.enum(["buy", "sell"], { errorMap: () => ({ message: "Side must be 'buy' or 'sell'" }) }),
    quantity: z.number().positive("Quantity must be positive"),
    order_type: z.enum(["market", "limit"], { errorMap: () => ({ message: "Order type must be 'market' or 'limit'" }) }),
    price: z.number().positive("Price must be positive").optional()
});

const riskToleranceSchema = z.object({
    account_id: z.string().optional()
});

const portfolioBalanceSchema = z.object({
    account_id: z.string().optional()
});

// HTTP Routes
app.get('/portfolio/summary', authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
        const userId = (req as any).userId;
        const query = portfolioSummarySchema.parse(req.query);
        const data = await getPortfolioSummary(userId, query.account_id);
        res.json(data);
    } catch (error) {
        if (error instanceof z.ZodError) {
            res.status(400).json({ error: error.errors[0].message });
        } else if (axios.isAxiosError(error)) {
            res.status(error.response?.status || 500).json({ error: error.response?.data?.message || error.message });
        } else {
            res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
        }
    }
});

app.get('/quotes/:symbol', authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
        const userId = (req as any).userId;
        const params = quoteSchema.parse(req.params);
        const data = await getRealtimeQuote(userId, params.symbol);
        res.json(data);
    } catch (error) {
        if (error instanceof z.ZodError) {
            res.status(400).json({ error: error.errors[0].message });
        } else if (axios.isAxiosError(error)) {
            res.status(error.response?.status || 500).json({ error: error.response?.data?.message || error.message });
        } else {
            res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
        }
    }
});

app.post('/orders', authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
        const userId = (req as any).userId;
        const body = orderSchema.parse(req.body);
        const data = await executeTradeOrder(userId, body.symbol, body.side, body.quantity, body.order_type, body.price);
        res.json(data);
    } catch (error) {
        if (error instanceof z.ZodError) {
            res.status(400).json({ error: error.errors[0].message });
        } else if (axios.isAxiosError(error)) {
            res.status(error.response?.status || 500).json({ error: error.response?.data?.message || error.message });
        } else {
            res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
        }
    }
});

app.get('/risk/tolerance', authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
        const userId = (req as any).userId;
        const query = riskToleranceSchema.parse(req.query);
        const data = await checkRiskTolerance(userId, query.account_id);
        res.json(data);
    } catch (error) {
        if (error instanceof z.ZodError) {
            res.status(400).json({ error: error.errors[0].message });
        } else if (axios.isAxiosError(error)) {
            res.status(error.response?.status || 500).json({ error: error.response?.data?.message || error.message });
        } else {
            res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
        }
    }
});

app.get('/portfolio/balance', authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
        const userId = (req as any).userId;
        const query = portfolioBalanceSchema.parse(req.query);
        const data = await getPortfolioBalance(userId, query.account_id);
        res.json(data);
    } catch (error) {
        if (error instanceof z.ZodError) {
            res.status(400).json({ error: error.errors[0].message });
        } else if (axios.isAxiosError(error)) {
            res.status(error.response?.status || 500).json({ error: error.response?.data?.message || error.message });
        } else {
            res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
        }
    }
});

// Create an MCP server
const server = new Server(
    {
        name: "airtrade-server",
        version: "1.0.0",
    },
    {
        capabilities: {
            tools: {},
        },
    }
);

// List of available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [
            {
                name: "get_portfolio_summary",
                description: "Get a summary of the trading portfolio",
                inputSchema: {
                    type: "object",
                    properties: {
                        user_id: {
                            type: "string",
                            description: "User ID for authentication"
                        },
                        account_id: {
                            type: "string",
                            description: "Account ID to get summary for (optional)"
                        }
                    },
                    required: ["user_id"]
                }
            },
            {
                name: "get_realtime_quote",
                description: "Get real-time quote for a stock symbol",
                inputSchema: {
                    type: "object",
                    properties: {
                        user_id: {
                            type: "string",
                            description: "User ID for authentication"
                        },
                        symbol: {
                            type: "string",
                            description: "Stock symbol (e.g., AAPL, GOOGL)"
                        }
                    },
                    required: ["user_id", "symbol"]
                }
            },
            {
                name: "execute_trade_order",
                description: "Execute a trade order",
                inputSchema: {
                    type: "object",
                    properties: {
                        user_id: {
                            type: "string",
                            description: "User ID for authentication"
                        },
                        symbol: {
                            type: "string",
                            description: "Stock symbol"
                        },
                        side: {
                            type: "string",
                            enum: ["buy", "sell"],
                            description: "Trade side"
                        },
                        quantity: {
                            type: "number",
                            description: "Number of shares"
                        },
                        order_type: {
                            type: "string",
                            enum: ["market", "limit"],
                            description: "Order type"
                        },
                        price: {
                            type: "number",
                            description: "Limit price (required for limit orders)"
                        }
                    },
                    required: ["user_id", "symbol", "side", "quantity", "order_type"]
                }
            },
            {
                name: "check_risk_tolerance",
                description: "Check risk tolerance for an account",
                inputSchema: {
                    type: "object",
                    properties: {
                        user_id: {
                            type: "string",
                            description: "User ID for authentication"
                        },
                        account_id: {
                            type: "string",
                            description: "Account ID to check risk for (optional)"
                        }
                    },
                    required: ["user_id"]
                }
            },
            {
                name: "get_portfolio_balance",
                description: "Get portfolio balance",
                inputSchema: {
                    type: "object",
                    properties: {
                        user_id: {
                            type: "string",
                            description: "User ID for authentication"
                        },
                        account_id: {
                            type: "string",
                            description: "Account ID to get balance for (optional)"
                        }
                    },
                    required: ["user_id"]
                }
            }
        ]
    };
});

// Tool: Get Portfolio Summary
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    switch (name) {
        case "get_portfolio_summary": {
            try {
                const user_id = args?.user_id as string;
                const tokenData = getUserToken(user_id);
                if (!tokenData) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Authentication required. Please authenticate first.",
                            },
                        ],
                        isError: true,
                    };
                }
                const userApiClient = axios.create({
                    baseURL: BASE_URL,
                    headers: {
                        'Authorization': `Bearer ${tokenData.access_token}`,
                        'Content-Type': 'application/json'
                    }
                });
                const account_id = args?.account_id as string | undefined;
                const params = account_id ? { account_id } : {};
                const response = await userApiClient.get('/portfolio/summary', { params });

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(response.data, null, 2),
                        },
                    ],
                };
            } catch (error) {
                if (axios.isAxiosError(error)) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: `API Error: ${error.response?.data?.message || error.message}`,
                            },
                        ],
                        isError: true,
                    };
                }
                throw error;
            }
        }

        case "get_realtime_quote": {
            try {
                const user_id = args?.user_id as string;
                const tokenData = getUserToken(user_id);
                if (!tokenData) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Authentication required. Please authenticate first.",
                            },
                        ],
                        isError: true,
                    };
                }
                const userApiClient = axios.create({
                    baseURL: BASE_URL,
                    headers: {
                        'Authorization': `Bearer ${tokenData.access_token}`,
                        'Content-Type': 'application/json'
                    }
                });
                const symbol = args?.symbol as string;
                const response = await userApiClient.get('/quotes/realtime', {
                    params: { symbol }
                });

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(response.data, null, 2),
                        },
                    ],
                };
            } catch (error) {
                if (axios.isAxiosError(error)) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: `API Error: ${error.response?.data?.message || error.message}`,
                            },
                        ],
                        isError: true,
                    };
                }
                throw error;
            }
        }

        case "execute_trade_order": {
            try {
                const user_id = args?.user_id as string;
                const tokenData = getUserToken(user_id);
                if (!tokenData) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Authentication required. Please authenticate first.",
                            },
                        ],
                        isError: true,
                    };
                }
                const userApiClient = axios.create({
                    baseURL: BASE_URL,
                    headers: {
                        'Authorization': `Bearer ${tokenData.access_token}`,
                        'Content-Type': 'application/json'
                    }
                });
                const symbol = args?.symbol as string;
                const side = args?.side as string;
                const quantity = args?.quantity as number;
                const order_type = args?.order_type as string;
                const price = args?.price as number | undefined;

                if (order_type === 'limit' && !price) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Price is required for limit orders",
                            },
                        ],
                        isError: true,
                    };
                }

                const orderData = {
                    symbol,
                    side,
                    quantity,
                    order_type,
                    ...(price && { price })
                };

                const response = await userApiClient.post('/orders', orderData);

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(response.data, null, 2),
                        },
                    ],
                };
            } catch (error) {
                if (axios.isAxiosError(error)) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: `API Error: ${error.response?.data?.message || error.message}`,
                            },
                        ],
                        isError: true,
                    };
                }
                throw error;
            }
        }

        case "check_risk_tolerance": {
            try {
                const user_id = args?.user_id as string;
                const tokenData = getUserToken(user_id);
                if (!tokenData) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Authentication required. Please authenticate first.",
                            },
                        ],
                        isError: true,
                    };
                }
                const userApiClient = axios.create({
                    baseURL: BASE_URL,
                    headers: {
                        'Authorization': `Bearer ${tokenData.access_token}`,
                        'Content-Type': 'application/json'
                    }
                });
                const account_id = args?.account_id as string | undefined;
                const params = account_id ? { account_id } : {};
                const response = await userApiClient.get('/risk/tolerance', { params });

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(response.data, null, 2),
                        },
                    ],
                };
            } catch (error) {
                if (axios.isAxiosError(error)) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: `API Error: ${error.response?.data?.message || error.message}`,
                            },
                        ],
                        isError: true,
                    };
                }
                throw error;
            }
        }

        case "get_portfolio_balance": {
            try {
                const user_id = args?.user_id as string;
                const tokenData = getUserToken(user_id);
                if (!tokenData) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Authentication required. Please authenticate first.",
                            },
                        ],
                        isError: true,
                    };
                }
                const userApiClient = axios.create({
                    baseURL: BASE_URL,
                    headers: {
                        'Authorization': `Bearer ${tokenData.access_token}`,
                        'Content-Type': 'application/json'
                    }
                });
                const account_id = args?.account_id as string | undefined;
                const params = account_id ? { account_id } : {};
                const response = await userApiClient.get('/portfolio/balance', { params });

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(response.data, null, 2),
                        },
                    ],
                };
            } catch (error) {
                if (axios.isAxiosError(error)) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: `API Error: ${error.response?.data?.message || error.message}`,
                            },
                        ],
                        isError: true,
                    };
                }
                throw error;
            }
        }

        default:
            throw new McpError(
                ErrorCode.MethodNotFound,
                `Unknown tool: ${name}`
            );
    }
});


// Determine mode from environment variable (default: both)
const MODE = process.env.MODE || 'both';

if (MODE === 'http' || MODE === 'both') {
    // Start HTTP server
    app.listen(PORT, () => {
        console.error(`HTTP API server running on port ${PORT}`);
    });
}

if (MODE === 'mcp' || MODE === 'both') {
    // Start receiving messages on stdin and sending messages on stdout
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('AirTrade MCP server running on stdio');
}