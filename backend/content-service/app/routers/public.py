"""Read-only content API consumed by the public frontend."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.cache import get_json, set_json
from shared.config import settings
from shared.content_service import (
    build_landing,
    build_page_content,
    get_page,
    load_categories,
    load_faqs,
    load_features,
    load_navigation,
    load_plans,
    page_meta,
)
from shared.database import get_db
from shared.models import SitePage
from shared.schemas import (
    CategoryOut,
    FaqOut,
    FeatureOut,
    LandingOut,
    NavOut,
    PageContentOut,
    PageMeta,
    PlanOut,
)

router = APIRouter(prefix="/api/content", tags=["content"])


@router.get("/landing", response_model=LandingOut)
def get_landing(
    locale: str = Query(default=settings.content_locale, max_length=20),
    db: Session = Depends(get_db),
) -> LandingOut:
    # The landing page is the most requested payload. Cache it briefly in
    # Redis; when Redis is absent this is a no-op and MySQL answers as before.
    cache_key = f"content:landing:{locale}"
    cached = get_json(cache_key)
    if cached:
        try:
            return LandingOut.model_validate(cached)
        except ValueError:
            pass  # stale or incompatible shape: rebuild from MySQL

    page = get_page(db, "home", published_only=True)
    if page is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The home page is not published.",
        )
    landing = build_landing(db, page, locale=locale)
    set_json(cache_key, landing.model_dump(mode="json"))
    return landing


@router.get("/pages", response_model=list[PageMeta])
def list_pages(db: Session = Depends(get_db)) -> list[PageMeta]:
    cache_key = "content:pages"
    cached = get_json(cache_key)
    if cached:
        try:
            return [PageMeta.model_validate(item) for item in cached]
        except ValueError:
            pass

    pages = db.scalars(
        select(SitePage)
        .where(SitePage.status == "published")
        .order_by(SitePage.id.asc())
    ).all()
    result = [page_meta(page) for page in pages]
    set_json(cache_key, [item.model_dump(mode="json") for item in result])
    return result


@router.get("/pages/{slug}", response_model=PageContentOut)
def get_page_content(
    slug: str,
    locale: str = Query(default=settings.content_locale, max_length=20),
    db: Session = Depends(get_db),
) -> PageContentOut:
    cache_key = f"content:page:{slug}:{locale}"
    cached = get_json(cache_key)
    if cached:
        try:
            return PageContentOut.model_validate(cached)
        except ValueError:
            pass

    page = get_page(db, slug, published_only=True)
    if page is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Page '{slug}' is not published.",
        )
    content = build_page_content(db, page, locale=locale)
    set_json(cache_key, content.model_dump(mode="json"))
    return content


@router.get("/navigation", response_model=dict[str, list[NavOut]])
def get_navigation(
    db: Session = Depends(get_db),
) -> dict[str, list[NavOut]]:
    return load_navigation(db, active_only=True)


@router.get("/features", response_model=list[FeatureOut])
def get_features(db: Session = Depends(get_db)) -> list[FeatureOut]:
    return load_features(db, active_only=True)


@router.get("/faqs", response_model=list[FaqOut])
def get_faqs(db: Session = Depends(get_db)) -> list[FaqOut]:
    return load_faqs(db, active_only=True)


@router.get("/plans", response_model=list[PlanOut])
def get_plans(db: Session = Depends(get_db)) -> list[PlanOut]:
    return load_plans(db, active_only=True)


@router.get("/categories", response_model=list[CategoryOut])
def get_categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    return load_categories(db, active_only=True)
