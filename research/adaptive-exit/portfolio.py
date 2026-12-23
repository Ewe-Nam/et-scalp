"""At most six open positions across the desk, in time order."""
import numpy as np

CAP = 6


def admit(E, x, no_averaging=True, cap=CAP):
    """E: entries in time order. x: that exit's outcome for the same rows. Returns taken, reason, most open."""
    t, side, price = E.t.values, E.side.values, E.price.values
    bid, ask, end = E.bid.values, E.ask.values, t + x.hold.values * 1000
    taken, why, live, most = np.zeros(len(E), bool), np.full(len(E), "", dtype=object), [], 0
    for i in range(len(E)):
        live = [j for j in live if end[j] > t[i]]                # a slot is free only once its position has closed
        if len(live) >= cap:
            why[i] = "full"; continue
        if no_averaging and any(side[j] == side[i] and side[j] * ((bid[i] if side[j] == 1 else ask[i]) - price[j]) < 0 for j in live):
            why[i] = "averaging"; continue
        taken[i] = True; live.append(i); most = max(most, len(live))
        assert len(live) <= cap
    return taken, why, most
