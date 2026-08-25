from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from .config import settings

def sqlalchemy_url(url: str | None) -> str | None:
    """Accept the standard Neon URL and select Psycopg's async SQLAlchemy driver."""
    if not url:
        return None
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    return url


engine = create_async_engine(sqlalchemy_url(settings.database_url), pool_pre_ping=True) if settings.database_url else None
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession) if engine else None
