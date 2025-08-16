from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from typing import List
from pathlib import Path
import math

app = FastAPI(title="Finance Bike Planner API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "frontend"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

@app.get("/")
def serve_index():
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Frontend not found. Ensure frontend files are present.")
    return FileResponse(index_file)

class CalcRequest(BaseModel):
    target_price: float = Field(..., gt=0, description="Target price today (e.g., 200000 for ₹2 lakh)")
    years: int = Field(0, ge=0)
    months: int = Field(0, ge=0)
    inflation_rate: float = Field(7.0, ge=0, le=100, description="Annual inflation in %")
    expected_return_rate: float = Field(12.0, ge=0, le=100, description="Annual expected MF return in %")
    lumpsum: float = Field(0.0, ge=0, description="Optional amount invested today")

class MonthPoint(BaseModel):
    month: int
    contribution: float
    interest: float
    balance: float

class CalcResponse(BaseModel):
    months: int
    inflation_monthly: float
    return_monthly: float
    inflated_goal: float
    required_sip: float
    total_contributions: float  # includes lumpsum + all SIPs
    projected_value: float
    surplus_or_shortfall: float
    today_price: float
    return_amount: float
    schedule: List[MonthPoint]

@app.post("/api/calculate", response_model=CalcResponse)
def calculate(req: CalcRequest):
    n = req.years * 12 + req.months
    if n <= 0:
        raise HTTPException(status_code=400, detail="Time horizon must be at least 1 month.")

    I = req.inflation_rate / 100.0
    R = req.expected_return_rate / 100.0

    # Effective monthly rates from annual
    i = (1.0 + I) ** (1.0 / 12.0) - 1.0 if I > 0.0 else 0.0
    r = (1.0 + R) ** (1.0 / 12.0) - 1.0 if R > 0.0 else 0.0

    # Powers (compute once)
    one_plus_i_pow_n = (1.0 + i) ** n if i > 0.0 else 1.0
    one_plus_r_pow_n = (1.0 + r) ** n if r > 0.0 else 1.0

    # Inflated goal (compounded monthly)
    inflated_goal = req.target_price * one_plus_i_pow_n

    # FV of any lumpsum
    fv_lump = req.lumpsum * one_plus_r_pow_n

    # SIP factor (annuity-immediate). Use tolerance near r=0 for numerical stability.
    EPS = 1e-12
    if abs(r) < EPS:
        sip_factor = float(n)  # simple sum of n equal contributions
    else:
        sip_factor = (one_plus_r_pow_n - 1.0) / r

    required_sip = max(0.0, (inflated_goal - fv_lump) / sip_factor)

    # Schedule (end-of-month SIP: interest first, then contribution)
    schedule: List[MonthPoint] = []
    balance = req.lumpsum
    total_contrib = req.lumpsum

    for m in range(1, n + 1):
        interest = balance * r
        balance += interest
        balance += required_sip
        total_contrib += required_sip
        schedule.append(MonthPoint(month=m, contribution=required_sip, interest=interest, balance=balance))

    projected_value = balance
    surplus_or_shortfall = projected_value - inflated_goal
    today_price = req.target_price
    return_amount = projected_value - total_contrib  # growth only

    return CalcResponse(
        months=n,
        inflation_monthly=i,
        return_monthly=r,
        inflated_goal=inflated_goal,
        required_sip=required_sip,
        total_contributions=total_contrib,  # lumpsum + SIPs
        projected_value=projected_value,
        surplus_or_shortfall=surplus_or_shortfall,
        today_price=today_price,
        return_amount=return_amount,
        schedule=schedule,
    )
