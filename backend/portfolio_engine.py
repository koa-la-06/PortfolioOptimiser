import pandas as pd
import numpy as np
import cvxpy as cp

DEFAULT_BROKERAGE_FEE = 0.001  # 0.10% (10 bps) fixed fee per stock in Hard Mode

def load_data(csv_path="nifty50_historical_data.csv"):
    """Load historical Nifty 50 data."""
    df = pd.read_csv(csv_path)
    return df[["Date", "Ticker", "Daily_Return", "Sector"]]


def solve_single_optimization(
    returns_df,
    base_constraints,
    objective,
    w,
    risk_free_rate,
    manual_target_return,
    brokerage_fee=0.0,
    stock_indicator=None
):
    """Solve the minimum-risk portfolio optimization problem."""

    target_to_use = manual_target_return
    best_sharpe = None

    # Automatic Sharpe ratio target selection
    if manual_target_return is None:

        mu_vec = returns_df.mean().values * 252
        max_possible = float(np.max(mu_vec)) - (brokerage_fee if stock_indicator is not None else 0.0)
        upper_bound = max(0.30, max_possible * 0.95)
        lower_bound = min(risk_free_rate + 0.01, upper_bound * 0.5)

        test_targets = np.linspace(lower_bound, upper_bound, 25)
        best_sharpe = -1e9
        target_to_use = None

        for target in test_targets:

            gross_return = mu_vec @ w

            if stock_indicator is not None:
                net_return = gross_return - brokerage_fee * cp.sum(stock_indicator)
            else:
                net_return = gross_return

            constraints = base_constraints + [net_return >= target]

            prob = cp.Problem(objective, constraints)

            try:
                prob.solve(solver=cp.CPLEX, verbose=False)

                if prob.status == "optimal" and prob.value is not None:

                    volatility = float(np.sqrt(max(prob.value * 2, 0.0)))
                    achieved_return = float(net_return.value)

                    sharpe = (
                        (achieved_return - risk_free_rate) / volatility
                        if volatility > 1e-8
                        else 0.0
                    )

                    if sharpe > best_sharpe:
                        best_sharpe = sharpe
                        target_to_use = target

            except cp.error.SolverError:
                continue

        if target_to_use is None:
            return {
                "status": "error",
                "message": "Infeasible target selection."
            }

    # Solve using selected target return
    gross_return = returns_df.mean().values * 252 @ w

    if stock_indicator is not None:
        net_return = gross_return - brokerage_fee * cp.sum(stock_indicator)
    else:
        net_return = gross_return

    final_constraints = base_constraints + [
        net_return >= target_to_use
    ]

    final_problem = cp.Problem(objective, final_constraints)

    try:
        final_problem.solve(solver=cp.CPLEX, verbose=False)

    except cp.error.SolverError:
        return {
            "status": "error",
            "message": "Solver Error. CPLEX is required."
        }

    if final_problem.status != "optimal":
        return {
            "status": "error",
            "message": f"Infeasible at {target_to_use * 100}% return."
        }

    # Extract stock allocations
    chosen_stocks = {}

    for ticker, weight in zip(returns_df.columns, w.value):

        if weight > 0.0001:
            chosen_stocks[ticker] = float(round(weight * 100, 2))
    
    gross_expected_return = float(
        returns_df.mean().values @ w.value * 252
    )

    num_stocks = len(chosen_stocks)

    total_fees = (
        brokerage_fee * num_stocks
        if stock_indicator is not None
        else 0.0
)

    expected_return = gross_expected_return - total_fees

    risk_variance = float(final_problem.value * 2)
    volatility = float(np.sqrt(max(risk_variance, 0)))

    sharpe_ratio = (
    (expected_return - risk_free_rate) / volatility
    if volatility > 0
    else 0.0
)

    return {
    "status": "success",
    "type": "Auto-Sharpe" if manual_target_return is None else "Manual",
    "target_return_used": float(round(target_to_use * 100, 2)),
    "expected_return": expected_return,
    "gross_expected_return": gross_expected_return,
    "volatility": volatility,
    "total_fees": total_fees,
    "num_stocks": num_stocks,
    "max_sharpe_ratio": float(round(sharpe_ratio, 4)),
    "risk_variance": float(round(risk_variance, 5)),
    "portfolio": chosen_stocks
}

def generate_portfolio(
    df,
    current_date,
    window_years,
    K,
    allowed_sectors,
    manual_target_return=None,
    mode="both",
    start_date=None,
    brokerage_fee=None
):
    """
    Quantitative Portfolio Optimization Engine.

    mode="easy": Unconstrained QP.
    mode="hard": MIQP with maximum stock count and sector restrictions.
    mode="both": Returns both optimization results.
    """

    risk_free_rate = 0.07

    # ----------------------------------
    # 1. FILTER HISTORICAL DATE RANGE
    # ----------------------------------

    end_date_dt = pd.to_datetime(current_date)

    if start_date is not None:
        start_date_dt = pd.to_datetime(start_date)
    else:
        start_date_dt = (
            end_date_dt - pd.DateOffset(years=window_years)
        )

    df_dates = pd.to_datetime(df["Date"], errors="coerce",utc=True).dt.tz_localize(None)

    mask = (
        (df_dates >= start_date_dt) &
        (df_dates <= end_date_dt)
    )

    training_df = df.loc[mask].copy()

    if training_df.empty:
        return {
            "status": "error",
            "message": "No data available for this date range."
        }

    # ----------------------------------
    # 2. PREPARE RETURNS DATA
    # ----------------------------------

    sector_map = (
        training_df.drop_duplicates("Ticker")
        .set_index("Ticker")["Sector"]
        .to_dict()
    )

    returns_df = training_df.pivot(
    index="Date",
    columns="Ticker",
    values="Daily_Return"
)
    returns_df = returns_df.dropna(axis=1, how="all")

    if returns_df.empty or len(returns_df.columns) == 0:
        return {
            "status": "error",
            "message": "Insufficient historical return data."
        }

    # Annualized expected returns and covariance
    mu = returns_df.mean() * 252
    Sigma_df = returns_df.cov(min_periods=252).fillna(0.0) * 252

    Sigma_mat = 0.5 * (Sigma_df.values + Sigma_df.values.T)
    eigvals, eigvecs = np.linalg.eigh(Sigma_mat)
    eigvals = np.maximum(eigvals, 1e-8)
    Sigma_psd = eigvecs @ np.diag(eigvals) @ eigvecs.T
    Sigma_psd = 0.5 * (Sigma_psd + Sigma_psd.T)

    N = len(mu)

    # ----------------------------------
    # 3. PREPARE RESPONSE
    # ----------------------------------

    response = {
        "status": "success"
    }

    # ----------------------------------
    # 4. EASY VERSION - QP
    # ----------------------------------

    if mode in ["easy", "both"]:

        w_easy = cp.Variable(N)

        risk_easy = cp.quad_form(w_easy, Sigma_psd)

        obj_easy = cp.Minimize(0.5 * risk_easy)
        brokerage_fee=0.0
        stock_indicator=None
        base_constraints_easy = [
            cp.sum(w_easy) == 1,
            w_easy >= 0
        ]

        easy_result = solve_single_optimization(
            returns_df,
            base_constraints_easy,
            obj_easy,
            w_easy,
            risk_free_rate,
            manual_target_return
        )

        response["easy_version"] = easy_result

    # ----------------------------------
    # 5. HARD VERSION - MIQP
    # ----------------------------------

    if mode in ["hard", "both"]:

        w_hard = cp.Variable(N)

        y_hard = cp.Variable(N, boolean=True)

        risk_hard = cp.quad_form(w_hard, Sigma_psd)

        obj_hard = cp.Minimize(0.5 * risk_hard)

        active_fee = DEFAULT_BROKERAGE_FEE if brokerage_fee is None else brokerage_fee

        base_constraints_hard = [
            cp.sum(w_hard) == 1,
            w_hard >= 0,
            w_hard <= y_hard,
            cp.sum(y_hard) <= K
        ]

        # Restrict stocks to selected sectors
        for idx, ticker in enumerate(returns_df.columns):

            stock_sector = sector_map.get(ticker, "")

            if stock_sector not in allowed_sectors:
                base_constraints_hard.append(
                    y_hard[idx] == 0
                )

        hard_result = solve_single_optimization(
            returns_df,
            base_constraints_hard,
            obj_hard,
            w_hard,
            risk_free_rate,
            manual_target_return,
            brokerage_fee=active_fee,
            stock_indicator=y_hard
        )

        response["hard_version"] = hard_result

    return response