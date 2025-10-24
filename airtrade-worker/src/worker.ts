import { z } from 'zod';

interface Env {
    AIRTRADE_KV: KVNamespace;
    AIRTRADE_CLIENT_ID: string;
    AIRTRADE_CLIENT_SECRET: string;
    AIRTRADE_ACCESS_TOKEN: string;
}

interface TokenData {
    access_token: string;
    refresh_token: string;
    expires_at: string; // ISO string for KV storage
}

// Helper function to convert URLSearchParams to a plain object
function urlSearchParamsToObject(params: URLSearchParams): Record<string, string> {
    const obj: Record<string, string> = {};
    params.forEach((value, key) => {
        obj[key] = value;
    });
    return obj;
}

// KV-based token storage functions
async function getUserToken(userId: string, env: Env): Promise<TokenData | null> {
    try {
        const tokenData = await env.AIRTRADE_KV.get(`token:${userId}`);
        if (!tokenData) return null;

        const parsed = JSON.parse(tokenData);
        return {
            access_token: parsed.access_token,
            refresh_token: parsed.refresh_token,
            expires_at: parsed.expires_at
        };
    } catch (error) {
        console.error('Error getting user token:', error);
        return null;
    }
}

async function setUserToken(userId: string, tokenData: TokenData, env: Env): Promise<void> {
    try {
        await env.AIRTRADE_KV.put(`token:${userId}`, JSON.stringify(tokenData));
        await env.AIRTRADE_KV.put(`token_to_user:${tokenData.access_token}`, userId);
    } catch (error) {
        console.error('Error setting user token:', error);
        throw error;
    }
}

async function deleteUserToken(userId: string, env: Env): Promise<boolean> {
    try {
        const tokenData = await getUserToken(userId, env);
        if (tokenData) {
            await env.AIRTRADE_KV.delete(`token_to_user:${tokenData.access_token}`);
        }
        await env.AIRTRADE_KV.delete(`token:${userId}`);
        return true;
    } catch (error) {
        console.error('Error deleting user token:', error);
        return false;
    }
}

// Authentication helper functions
async function getUserIdFromToken(token: string, env: Env): Promise<string | null> {
    try {
        const userId = await env.AIRTRADE_KV.get(`token_to_user:${token}`);
        return userId || null;
    } catch (error) {
        console.error('Error getting user ID from token:', error);
        return null;
    }
}

function isTokenExpired(tokenData: TokenData): boolean {
    const expiresAt = new Date(tokenData.expires_at);
    return Date.now() >= expiresAt.getTime();
}

// CORS headers
const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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

// Trading API functions using native fetch
async function getPortfolioSummary(userId: string, accountId: string | undefined, env: Env): Promise<any> {
    const tokenData = await getUserToken(userId, env);
    if (!tokenData || isTokenExpired(tokenData)) {
        throw new Error("Authentication required. Please authenticate first.");
    }

    const baseURL = 'https://finance.webdevineer.com';
    const url = new URL('/portfolio/summary', baseURL);
    if (accountId) {
        url.searchParams.set('account_id', accountId);
    }

    const response = await fetch(url.toString(), {
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({ message: 'Unknown error' })) as { message?: string };
        throw new Error(errorData.message || `HTTP ${response.status}`);
    }

    return response.json();
}

async function getRealtimeQuote(userId: string, symbol: string, env: Env): Promise<any> {
    const tokenData = await getUserToken(userId, env);
    if (!tokenData || isTokenExpired(tokenData)) {
        throw new Error("Authentication required. Please authenticate first.");
    }

    const baseURL = 'https://finance.webdevineer.com';
    const url = new URL('/quotes/realtime', baseURL);
    url.searchParams.set('symbol', symbol);

    const response = await fetch(url.toString(), {
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({ message: 'Unknown error' })) as { message?: string };
        throw new Error(errorData.message || `HTTP ${response.status}`);
    }

    return response.json();
}

async function executeTradeOrder(userId: string, symbol: string, side: string, quantity: number, orderType: string, price: number | undefined, env: Env): Promise<any> {
    const tokenData = await getUserToken(userId, env);
    if (!tokenData || isTokenExpired(tokenData)) {
        throw new Error("Authentication required. Please authenticate first.");
    }

    if (orderType === 'limit' && !price) {
        throw new Error("Price is required for limit orders");
    }

    const baseURL = 'https://finance.webdevineer.com';
    const orderData = {
        symbol,
        side,
        quantity,
        order_type: orderType,
        ...(price && { price })
    };

    const response = await fetch(`${baseURL}/orders`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(orderData)
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({ message: 'Unknown error' })) as { message?: string };
        throw new Error(errorData.message || `HTTP ${response.status}`);
    }

    return response.json();
}

async function checkRiskTolerance(userId: string, accountId: string | undefined, env: Env): Promise<any> {
    const tokenData = await getUserToken(userId, env);
    if (!tokenData || isTokenExpired(tokenData)) {
        throw new Error("Authentication required. Please authenticate first.");
    }

    const baseURL = 'https://finance.webdevineer.com';
    const url = new URL('/risk/tolerance', baseURL);
    if (accountId) {
        url.searchParams.set('account_id', accountId);
    }

    const response = await fetch(url.toString(), {
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({ message: 'Unknown error' })) as { message?: string };
        throw new Error(errorData.message || `HTTP ${response.status}`);
    }

    return response.json();
}

async function getPortfolioBalance(userId: string, accountId: string | undefined, env: Env): Promise<any> {
    const tokenData = await getUserToken(userId, env);
    if (!tokenData || isTokenExpired(tokenData)) {
        throw new Error("Authentication required. Please authenticate first.");
    }

    const baseURL = 'https://finance.webdevineer.com';
    const url = new URL('/portfolio/balance', baseURL);
    if (accountId) {
        url.searchParams.set('account_id', accountId);
    }

    const response = await fetch(url.toString(), {
        headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        }
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({ message: 'Unknown error' })) as { message?: string };
        throw new Error(errorData.message || `HTTP ${response.status}`);
    }

    return response.json();
}

// Authentication middleware for Workers
async function authenticateRequest(request: Request, env: Env): Promise<{ userId: string } | { error: string }> {
    const authHeader = request.headers.get('authorization');
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
        return { error: 'Access token required' };
    }

    const userId = await getUserIdFromToken(token, env);
    if (!userId) {
        return { error: 'Invalid token' };
    }

    return { userId };
}

// Main fetch handler
export default {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
        // Handle CORS preflight
        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders });
        }

        const url = new URL(request.url);

        // Health check endpoint
        if (url.pathname === '/health') {
            return new Response('OK', {
                status: 200,
                headers: { ...corsHeaders, 'Content-Type': 'text/plain' }
            });
        }

        // Authenticate request
        const authResult = await authenticateRequest(request, env);
        if ('error' in authResult) {
            return new Response(JSON.stringify({ error: authResult.error }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        const { userId } = authResult;

        try {
            // Route matching
            if (request.method === 'GET' && url.pathname === '/portfolio/summary') {
                const query = portfolioSummarySchema.parse(urlSearchParamsToObject(url.searchParams));
                const data = await getPortfolioSummary(userId, query.account_id, env);
                return new Response(JSON.stringify(data), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            if (request.method === 'GET' && url.pathname.startsWith('/quotes/')) {
                const symbol = url.pathname.split('/quotes/')[1];
                const params = quoteSchema.parse({ symbol });
                const data = await getRealtimeQuote(userId, params.symbol, env);
                return new Response(JSON.stringify(data), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            if (request.method === 'POST' && url.pathname === '/orders') {
                const body = orderSchema.parse(await request.json());
                const data = await executeTradeOrder(userId, body.symbol, body.side, body.quantity, body.order_type, body.price, env);
                return new Response(JSON.stringify(data), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            if (request.method === 'GET' && url.pathname === '/risk/tolerance') {
                const query = riskToleranceSchema.parse(urlSearchParamsToObject(url.searchParams));
                const data = await checkRiskTolerance(userId, query.account_id, env);
                return new Response(JSON.stringify(data), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            if (request.method === 'GET' && url.pathname === '/portfolio/balance') {
                const query = portfolioBalanceSchema.parse(urlSearchParamsToObject(url.searchParams));
                const data = await getPortfolioBalance(userId, query.account_id, env);
                return new Response(JSON.stringify(data), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            // Not found
            return new Response(JSON.stringify({ error: 'Endpoint not found' }), {
                status: 404,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });

        } catch (error) {
            if (error instanceof z.ZodError) {
                return new Response(JSON.stringify({ error: error.errors[0].message }), {
                    status: 400,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            } else {
                console.error('API Error:', error);
                return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Internal server error' }), {
                    status: 500,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }
        }
    },
};