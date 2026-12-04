from django.urls import path

from routes.views import health, optimize_route

urlpatterns = [
    path("health/", health, name="health"),
    path("optimize-route/", optimize_route, name="optimize-route"),
]
