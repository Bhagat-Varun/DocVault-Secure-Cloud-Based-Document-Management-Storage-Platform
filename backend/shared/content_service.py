"""Read helpers that turn the content tables into API payloads."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import (
    DocumentCategory,
    LandingFaq,
    LandingFeature,
    Plan,
    SiteContentBlock,
    SiteNavigation,
    SitePage,
)
from .schemas import (
    BlockOut,
    CategoryOut,
    FaqOut,
    FeatureOut,
    LandingOut,
    NavOut,
    PageContentOut,
    PageMeta,
    PageOut,
    PlanOut,
)


def get_page(db: Session, slug: str, published_only: bool = True) -> SitePage | None:
    statement = select(SitePage).where(SitePage.slug == slug)
    if published_only:
        statement = statement.where(SitePage.status == "published")
    return db.scalar(statement)


def page_meta(page: SitePage) -> PageMeta:
    return PageMeta.model_validate(page)


def load_blocks(
    db: Session,
    page_slug: str,
    locale: str | None = None,
    active_only: bool = True,
) -> list[SiteContentBlock]:
    statement = select(SiteContentBlock).where(
        SiteContentBlock.page_slug == page_slug
    )
    if locale:
        statement = statement.where(SiteContentBlock.locale == locale)
    if active_only:
        statement = statement.where(SiteContentBlock.is_active.is_(True))
    statement = statement.order_by(
        SiteContentBlock.sort_order.asc(), SiteContentBlock.id.asc()
    )
    return list(db.scalars(statement).all())


def blocks_to_dict(blocks: list[SiteContentBlock]) -> dict[str, Any]:
    payload: dict[str, Any] = {}
    for block in blocks:
        payload[block.section_key] = block.content
    return payload


def load_navigation(db: Session, active_only: bool = True) -> dict[str, list[NavOut]]:
    statement = select(SiteNavigation)
    if active_only:
        statement = statement.where(SiteNavigation.is_active.is_(True))
    statement = statement.order_by(
        SiteNavigation.location.asc(),
        SiteNavigation.sort_order.asc(),
        SiteNavigation.id.asc(),
    )
    grouped: dict[str, list[NavOut]] = defaultdict(list)
    for item in db.scalars(statement).all():
        grouped[item.location].append(NavOut.model_validate(item))
    return dict(grouped)


def load_features(db: Session, active_only: bool = True) -> list[FeatureOut]:
    statement = select(LandingFeature)
    if active_only:
        statement = statement.where(LandingFeature.is_active.is_(True))
    statement = statement.order_by(
        LandingFeature.sort_order.asc(), LandingFeature.id.asc()
    )
    return [FeatureOut.model_validate(item) for item in db.scalars(statement).all()]


def load_faqs(db: Session, active_only: bool = True) -> list[FaqOut]:
    statement = select(LandingFaq)
    if active_only:
        statement = statement.where(LandingFaq.is_active.is_(True))
    statement = statement.order_by(LandingFaq.sort_order.asc(), LandingFaq.id.asc())
    return [FaqOut.model_validate(item) for item in db.scalars(statement).all()]


def load_plans(db: Session, active_only: bool = True) -> list[PlanOut]:
    statement = select(Plan)
    if active_only:
        statement = statement.where(Plan.is_active.is_(True))
    statement = statement.order_by(Plan.sort_order.asc(), Plan.id.asc())
    return [PlanOut.model_validate(item) for item in db.scalars(statement).all()]


def load_categories(db: Session, active_only: bool = True) -> list[CategoryOut]:
    # Only built-in categories belong to the public site; user-created ones are
    # private to their owner.
    statement = select(DocumentCategory).where(DocumentCategory.user_id.is_(None))
    if active_only:
        statement = statement.where(DocumentCategory.is_active.is_(True))
    statement = statement.order_by(
        DocumentCategory.sort_order.asc(), DocumentCategory.id.asc()
    )
    return [CategoryOut.model_validate(item) for item in db.scalars(statement).all()]


def build_page_content(
    db: Session, page: SitePage, locale: str = "en"
) -> PageContentOut:
    blocks = load_blocks(db, page.slug, locale=locale, active_only=True)
    return PageContentOut(
        page=page_meta(page),
        blocks=blocks_to_dict(blocks),
        navigation=load_navigation(db, active_only=True),
    )


def build_landing(db: Session, page: SitePage, locale: str = "en") -> LandingOut:
    page_content = build_page_content(db, page, locale=locale)
    return LandingOut(
        **page_content.model_dump(),
        features=load_features(db, active_only=True),
        faqs=load_faqs(db, active_only=True),
        plans=load_plans(db, active_only=True),
        categories=load_categories(db, active_only=True),
    )


def build_admin_page(db: Session, page: SitePage) -> PageOut:
    blocks = list(
        db.scalars(
            select(SiteContentBlock)
            .where(SiteContentBlock.page_slug == page.slug)
            .order_by(
                SiteContentBlock.sort_order.asc(),
                SiteContentBlock.id.asc(),
            )
        ).all()
    )
    return PageOut(
        **page_meta(page).model_dump(),
        blocks=[BlockOut.model_validate(block) for block in blocks],
    )


def build_admin_pages(db: Session) -> list[PageOut]:
    pages = list(db.scalars(select(SitePage).order_by(SitePage.id.asc())).all())
    return [build_admin_page(db, page) for page in pages]
