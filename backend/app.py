from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
import pandas as pd
import numpy as np
import uvicorn

from portfolio_engine import load_data, generate_portfolio

app = FastAPI()


# ==========================================
# 1. CORS CONFIGURATION
# ==========================================

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==========================================
# 2. LOAD HISTORICAL DATA
# ==========================================


df_global = load_data("nifty50_historical_data.csv")


# Normalize dataset dates once
df_global["Date"] = pd.to_datetime(
    df_global["Date"],
    errors="coerce",
    utc=True
).dt.tz_localize(None)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "portfolio-optimizer"}


# ==========================================
# 3. METADATA ENDPOINT
# ==========================================

@app.get("/api/meta")
def get_metadata():

    dates = df_global["Date"].dropna()

    if dates.empty:
        raise HTTPException(
            status_code=500,
            detail="No valid dates found in historical dataset."
        )

    sector_counts = (
        df_global.groupby("Sector")["Ticker"]
        .nunique()
        .reset_index()
    )

    sectors = [
        {
            "name": row["Sector"],
            "stock_count": int(row["Ticker"])
        }
        for _, row in sector_counts.iterrows()
    ]

    return {
        "min_date": dates.min().strftime("%Y-%m-%d"),
        "max_date": dates.max().strftime("%Y-%m-%d"),
        "total_stocks": int(df_global["Ticker"].nunique()),
        "sectors": sectors
    }


# ==========================================
# 4. FRONTEND REQUEST SCHEMA
# ==========================================

class PortfolioRequest(BaseModel):

    model: str
    start_date: str
    end_date: str
    target_return: Optional[float] = None

    max_stocks: Optional[int] = None

    sectors: List[str] = Field(default_factory=list)

    brokerage_fee: Optional[float] = None


# ==========================================
# 5. OPTIMIZATION ENDPOINT
# ==========================================

@app.post("/api/optimize")
def optimize_endpoint(req: PortfolioRequest):

    print("\n========== OPTIMIZATION DEBUG ==========")
    print("Model:", req.model)
    print("Start date:", req.start_date)
    print("End date:", req.end_date)
    print("Target return:", req.target_return)
    print("Maximum stocks:", req.max_stocks)
    print("Selected sectors:", req.sectors)

    # Validate model
    if req.model not in ["easy", "hard"]:
        raise HTTPException(
            status_code=400,
            detail="Model must be easy or hard."
        )

    # Validate maximum stocks
    if req.model == "hard" and (
        req.max_stocks is None or req.max_stocks < 1
    ):
        raise HTTPException(
            status_code=400,
            detail="A valid maximum stock count is required."
        )

    # Validate dates
    try:
        start = pd.to_datetime(
            req.start_date, utc=True
        ).tz_localize(None)

        end = pd.to_datetime(
            req.end_date, utc=True
        ).tz_localize(None)

    except (ValueError, TypeError):
        raise HTTPException(
            status_code=400,
            detail="Invalid date format."
        )

    if start >= end:
        raise HTTPException(
            status_code=400,
            detail="Start date must be before end date."
        )

    available_dates = df_global["Date"].dropna()

    if available_dates.empty:
        raise HTTPException(
            status_code=500,
            detail="No valid dates in historical dataset."
        )

    if end < available_dates.min() or start > available_dates.max():
        raise HTTPException(
            status_code=400,
            detail="Selected dates have no overlap with the available data range."
        )

    # Clamp to dataset boundaries so broad date ranges automatically use all available years
    start = max(start, available_dates.min())
    end = min(end, available_dates.max())

    # Validate selected sectors for hard model
    if req.model == "hard" and not req.sectors:
        raise HTTPException(
            status_code=400,
            detail="Select at least one sector."
        )

    print("Date validation passed.")
    print("Starting portfolio optimizer...")

    # ======================================
    # 6. RUN PORTFOLIO OPTIMIZATION
    # ======================================

    try:
        raw_result = generate_portfolio(
            df=df_global,
            current_date=end.strftime("%Y-%m-%d"),
            window_years=5,
            K=req.max_stocks or df_global["Ticker"].nunique(),
            allowed_sectors=req.sectors,
            manual_target_return=req.target_return,
            mode=req.model,
            start_date=start.strftime("%Y-%m-%d"),
            brokerage_fee=req.brokerage_fee
        )

    except Exception as exc:
        print("OPTIMIZER EXCEPTION:", repr(exc))

        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred during optimization."
        )

    print("RAW OPTIMIZER RESULT:", raw_result)

    if raw_result.get("status") != "success":
        msg = raw_result.get("message", "Portfolio optimization failed.")
        code = "INSUFFICIENT_DATA" if "data" in msg.lower() else "INFEASIBLE"
        raise HTTPException(
            status_code=422,
            detail={"code": code, "message": msg}
        )

    # Select Easy or Hard result
    result_key = f"{req.model}_version"
    result = raw_result.get(result_key)

    if result is None:
        raise HTTPException(
            status_code=500,
            detail="Optimization result was not generated."
        )

    if result.get("status") != "success":
        print("OPTIMIZATION ERROR:", result)
        msg = result.get("message", "Optimization failed.")
        code = "INSUFFICIENT_DATA" if "data" in msg.lower() else "INFEASIBLE"
        raise HTTPException(
            status_code=422,
            detail={"code": code, "message": msg}
        )

    # ======================================
    # 7. CONVERT PORTFOLIO ALLOCATIONS
    # ======================================

    portfolio = result["portfolio"]

    sector_map = (
        df_global.drop_duplicates("Ticker")
        .set_index("Ticker")["Sector"]
        .to_dict()
    )

    allocations = [
        {
            "ticker": ticker,
            "sector": sector_map.get(ticker, "Unknown"),
            "weight": float(weight) / 100
        }
        for ticker, weight in portfolio.items()
    ]

    # ======================================
    # 8. CALCULATE SECTOR WEIGHTS
    # ======================================

    sector_totals = {}

    for stock in allocations:
        sector = stock["sector"]

        sector_totals[sector] = (
            sector_totals.get(sector, 0)
            + stock["weight"]
        )

    sector_weights = [
        {
            "sector": sector,
            "weight": float(weight)
        }
        for sector, weight in sector_totals.items()
    ]

    # ======================================
    # 9. PORTFOLIO METRICS
    # ======================================

    expected_return = float(result["expected_return"])

    volatility = float(
        result.get(
            "volatility",
            np.sqrt(result["risk_variance"])
        )
    )

    sharpe_ratio = float(result["max_sharpe_ratio"])

    # ======================================
    # 10. TRADING DAYS
    # ======================================

    trading_days = df_global.loc[
        (df_global["Date"] >= start)
        & (df_global["Date"] <= end),
        "Date"
    ].nunique()

    # ======================================
    # 11. RESPONSE TO REACT
    # ======================================

    return {
        "model": req.model,

        "period": {
            "start": req.start_date,
            "end": req.end_date,
            "trading_days": int(trading_days)
        },

        "allocations": allocations,

        "sector_weights": sector_weights,

        "metrics": {
            "expected_return": expected_return,
            "volatility": volatility,
            "sharpe_ratio": sharpe_ratio,
            "total_fees": (
            float(result["total_fees"])
                if req.model == "hard"
                else None),
            "num_stocks": len(allocations),
            "solver_status": "optimal",
            "solve_time_ms": 0
        }
    }


if __name__ == "__main__":
    import os

    # Get port from environment variable or use default 8000
    port = int(os.environ.get("PORT", 8000))

    # Run the app
    uvicorn.run(app, host="0.0.0.0", port=port)
