from django.urls import include, path

from routes.views import map_view

urlpatterns = [
    path("", map_view, name="route-map"),
    path("api/v1/", include("routes.urls")),
]
