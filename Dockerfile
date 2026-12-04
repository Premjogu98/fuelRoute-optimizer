FROM python:3.12.16-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 RUFF_NO_CACHE=true
WORKDIR /app

COPY requirements.txt requirements-dev.txt ./
RUN python -m pip install --only-binary=:all: -r requirements-dev.txt \
    && groupadd --system fuelroute \
    && useradd --system --gid fuelroute --no-create-home fuelroute \
    && install -d -o fuelroute -g fuelroute /var/lib/fuelroute

COPY manage.py pyproject.toml ./
COPY config/ config/
COPY routes/ routes/

RUN FUELROUTE_DEBUG=1 python manage.py collectstatic --noinput

USER fuelroute
EXPOSE 8000
CMD ["sh", "-ec", "python manage.py migrate --noinput && exec python manage.py runserver 0.0.0.0:8000"]
