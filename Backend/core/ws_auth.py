from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.middleware import BaseMiddleware

from core.authentication import MultiActorJWTAuthentication


@database_sync_to_async
def _authenticate_jwt_token(raw_token: str):
    if not raw_token:
        return None
    auth = MultiActorJWTAuthentication()
    try:
        validated = auth.get_validated_token(raw_token)
        return auth.get_user(validated)
    except Exception:
        return None


class JWTAuthMiddleware(BaseMiddleware):
    """Authenticate WebSocket connections via ?token=<jwt> or Authorization: Bearer <jwt>."""

    async def __call__(self, scope, receive, send):
        token = ''
        query_string = scope.get('query_string', b'').decode('utf-8', errors='ignore')
        params = parse_qs(query_string)
        if params.get('token'):
            token = params['token'][0]

        if not token:
            headers = dict(scope.get('headers', []))
            auth_header = headers.get(b'authorization', b'').decode('utf-8', errors='ignore')
            if auth_header.lower().startswith('bearer '):
                token = auth_header.split(' ', 1)[1].strip()

        scope['user'] = await _authenticate_jwt_token(token)
        return await super().__call__(scope, receive, send)
