# Helper functions for backend
def format_date(d):
    """Format a date object as ISO string."""
    return d.isoformat() if d else None
