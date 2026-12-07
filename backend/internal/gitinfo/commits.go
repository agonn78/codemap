package gitinfo

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strconv"
	"strings"
)

// Commit is one entry of the recent history.
type Commit struct {
	Hash      string `json:"hash"`
	ShortHash string `json:"shortHash"`
	Subject   string `json:"subject"`
	Author    string `json:"author"`
	Date      string `json:"date"`
}

// CommitsResponse is the `GET /api/v1/git/commits` payload.
type CommitsResponse struct {
	Available bool     `json:"available"`
	Limit     int      `json:"limit"`
	Commits   []Commit `json:"commits"`
}

// Commits returns up to limit recent commits, newest first.
func (s *Service) Commits(ctx context.Context, limit int) (*CommitsResponse, error) {
	if limit <= 0 {
		limit = defaultCommitList
	}
	if limit > maxCommitList {
		limit = maxCommitList
	}
	response := &CommitsResponse{Limit: limit, Commits: []Commit{}}
	repository, err := s.resolve(ctx)
	if err != nil {
		return nil, err
	}
	if repository == nil {
		return response, nil
	}
	response.Available = true
	output, err := s.run(ctx, repository.topLevel, s.timeout,
		"log", "-n", strconv.Itoa(limit), "--no-color", "--pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e")
	if err != nil {
		if isExitFailure(err) && !s.hasHead(ctx, repository.topLevel) {
			// A repository without any commit makes git log exit non-zero.
			return response, nil
		}
		return nil, fmt.Errorf("git log: %w", err)
	}
	response.Commits = parseCommits(output)
	return response, nil
}

func isExitFailure(err error) bool {
	var exit *exec.ExitError
	return errors.As(err, &exit)
}

func (s *Service) hasHead(ctx context.Context, topLevel string) bool {
	_, err := s.run(ctx, topLevel, detectTimeout(), "rev-parse", "--verify", "--quiet", "HEAD")
	return err == nil
}

func parseCommits(data []byte) []Commit {
	commits := make([]Commit, 0, defaultCommitList)
	for _, record := range strings.Split(string(data), "\x1e") {
		record = strings.Trim(record, "\n")
		if record == "" {
			continue
		}
		fields := strings.SplitN(record, "\x1f", 5)
		if len(fields) != 5 {
			continue
		}
		commits = append(commits, Commit{
			Hash:      fields[0],
			ShortHash: fields[1],
			Author:    fields[2],
			Date:      fields[3],
			Subject:   fields[4],
		})
	}
	return commits
}
